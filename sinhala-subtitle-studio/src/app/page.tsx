'use client';

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { AudioLines } from 'lucide-react';
import type {
  AspectRatioMode,
  CaptionLine,
  VideoProject,
} from '@/types/caption';
import { SAMPLE_PROJECT } from '@/data/sampleProject';
import { extractChunkedAudioForTranscription } from '@/lib/audioExtractor';
import {
  regroupCaptionLines,
  type CaptionSplitLevel,
} from '@/lib/captionChunker';
import { parseSrtToLines } from '@/lib/srtUtils';
import { parseJsonToCaptionLines } from '@/lib/captionJsonImport';
import SubtitleEditorPane from '@/components/editor/SubtitleEditorPane';
import PreviewStagePane from '@/components/editor/PreviewStagePane';
import StyleInspectorPane from '@/components/editor/StyleInspectorPane';
import ExportModal from '@/components/editor/ExportModal';
import NoiseReducerModal from '@/components/editor/NoiseReducerModal';

interface TranscribeApiResponse {
  lines?: CaptionLine[];
  provider?: string;
  model?: string;
  warning?: string;
  error?: string;
}

export default function HomePage() {
  const [project, setProject] = useState<VideoProject>(SAMPLE_PROJECT);
  const [selectedLineIds, setSelectedLineIds] = useState<string[]>(
    SAMPLE_PROJECT.lines[0] ? [SAMPLE_PROJECT.lines[0].id] : []
  );
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [singlishEnabled, setSinglishEnabled] = useState(false);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isNoiseReducerOpen, setIsNoiseReducerOpen] = useState(false);
  const [cleanedAudioUrl, setCleanedAudioUrl] = useState<string>('');
  const [cleanedAudioBuffer, setCleanedAudioBuffer] =
    useState<AudioBuffer | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeStatus, setTranscribeStatus] = useState<string | null>(null);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [splitLevel, setSplitLevel] = useState<CaptionSplitLevel>(3);

  // Keep refs for active object URLs to revoke cleanly on replace or unmount
  const videoUrlRef = useRef<string>('');
  const cleanedAudioUrlRef = useRef<string>('');
  const activeTranscribeIdRef = useRef<number>(0);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const splitLevelRef = useRef<CaptionSplitLevel>(splitLevel);
  splitLevelRef.current = splitLevel;

  const handleCancelTranscribe = useCallback(() => {
    activeTranscribeIdRef.current += 1;
    transcribeAbortRef.current?.abort();
    transcribeAbortRef.current = null;
    setIsTranscribing(false);
    setTranscribeStatus('Caption generation cancelled.');
  }, []);

  useEffect(() => {
    return () => {
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
      }
      if (cleanedAudioUrlRef.current) {
        URL.revokeObjectURL(cleanedAudioUrlRef.current);
      }
    };
  }, []);

  const handleApplyCleanedAudioToProject = useCallback(
    ({ buffer, wavBlob }: { buffer: AudioBuffer; wavBlob: Blob }) => {
      if (cleanedAudioUrlRef.current) {
        URL.revokeObjectURL(cleanedAudioUrlRef.current);
      }
      const nextUrl = URL.createObjectURL(wavBlob);
      cleanedAudioUrlRef.current = nextUrl;
      setCleanedAudioUrl(nextUrl);
      setCleanedAudioBuffer(buffer);
    },
    []
  );

  const handleClearProjectCleanedAudio = useCallback(() => {
    if (cleanedAudioUrlRef.current) {
      URL.revokeObjectURL(cleanedAudioUrlRef.current);
      cleanedAudioUrlRef.current = '';
    }
    setCleanedAudioUrl('');
    setCleanedAudioBuffer(null);
  }, []);

  const handleUpdateProject = useCallback(
    (updater: (prev: VideoProject) => VideoProject) => {
      setProject((prev) => {
        const next = updater(prev);
        // Prune any deleted line IDs from selection
        const validIds = new Set(next.lines.map((l) => l.id));
        setSelectedLineIds((curr) => curr.filter((id) => validIds.has(id)));
        return next;
      });
    },
    []
  );

  const handleSelectSingleLine = useCallback((id: string) => {
    setSelectedLineIds([id]);
  }, []);

  const handleToggleLineSelection = useCallback((id: string) => {
    setSelectedLineIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleSelectAllLines = useCallback(() => {
    setSelectedLineIds(project.lines.map((l) => l.id));
  }, [project.lines]);

  const handleClearSelection = useCallback(() => {
    setSelectedLineIds([]);
  }, []);

  const handleChangeSplitLevel = useCallback((level: CaptionSplitLevel) => {
    setSplitLevel(level);
    setProject((prev) => {
      if (prev.lines.length === 0) return prev;
      const regrouped = regroupCaptionLines(prev.lines, level);
      setSelectedLineIds((curr) => {
        const wasAllSelected =
          curr.length > 0 && curr.length === prev.lines.length;
        if (wasAllSelected) return regrouped.map((l) => l.id);
        return regrouped[0] ? [regrouped[0].id] : [];
      });
      return {
        ...prev,
        lines: regrouped,
      };
    });
  }, []);

  const transcribeMediaFile = useCallback(
    async (file: File, durationSec?: number, replaceExisting = true) => {
      transcribeAbortRef.current?.abort();
      const abortController = new AbortController();
      transcribeAbortRef.current = abortController;

      const requestId = ++activeTranscribeIdRef.current;
      setIsTranscribing(true);
      setTranscribeError(null);
      setTranscribeStatus('Analyzing audio & splitting at silence pauses…');

      const fmtMMSS = (sec: number) => {
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${m}:${String(s).padStart(2, '0')}`;
      };

      try {
        const { totalDurationSec, chunks } =
          await extractChunkedAudioForTranscription(file, 22);
        if (requestId !== activeTranscribeIdRef.current) return;

        const speechChunks = chunks.filter((c) => c.hasSpeech);
        if (speechChunks.length === 0) {
          setTranscribeError('No spoken speech was detected in this audio.');
          setTranscribeStatus(null);
          return;
        }

        const accumulatedLines: CaptionLine[] = [];
        let lastModel: string | undefined;
        let lastWarning: string | undefined;

        for (let idx = 0; idx < speechChunks.length; idx++) {
          if (requestId !== activeTranscribeIdRef.current) return;
          if (idx > 0) {
            await new Promise((r) => setTimeout(r, 350));
            if (requestId !== activeTranscribeIdRef.current) return;
          }
          const chunk = speechChunks[idx];
          const chunkDur =
            chunk.durationSec > 0
              ? chunk.durationSec
              : (durationSec ?? totalDurationSec);

          const rangeLabel =
            speechChunks.length > 1
              ? `part ${idx + 1} / ${speechChunks.length} (${fmtMMSS(chunk.offsetSec)}–${fmtMMSS(chunk.offsetSec + chunkDur)})`
              : 'audio';
          setTranscribeStatus(`Generating synced Sinhala captions (${rangeLabel})…`);

          const formData = new FormData();
          formData.append('file', chunk.file);
          formData.append('maxWordsPerLine', String(splitLevelRef.current));
          formData.append('chunkOffsetSec', String(Number(chunk.offsetSec.toFixed(3))));
          if (chunkDur && Number.isFinite(chunkDur) && chunkDur > 0) {
            formData.append('durationSec', String(Number(chunkDur.toFixed(3))));
          }
          if (chunk.speechRegions.length > 0) {
            formData.append('speechRegions', JSON.stringify(chunk.speechRegions));
          }

          // Per-chunk client timeout (65s) so the UI can never hang forever
          const chunkTimeout = window.setTimeout(
            () => abortController.abort(),
            65_000
          );
          let res: Response;
          try {
            res = await fetch('/api/transcribe', {
              method: 'POST',
              body: formData,
              signal: abortController.signal,
            });
          } finally {
            window.clearTimeout(chunkTimeout);
          }

          let data: TranscribeApiResponse;
          try {
            data = (await res.json()) as TranscribeApiResponse;
          } catch {
            throw new Error(
              `Server returned an invalid response (HTTP ${res.status}).`
            );
          }
          if (requestId !== activeTranscribeIdRef.current) return;

          if (!res.ok || data.error) {
            setTranscribeError(
              data.error || `Transcription failed (HTTP ${res.status})`
            );
            setTranscribeStatus(null);
            return;
          }

          if (data.model) lastModel = data.model;
          if (data.warning && speechChunks.length === 1) {
            lastWarning = data.warning;
          }

          const partLines = data.lines ?? [];
          for (const line of partLines) {
            // Prevent any cross-chunk boundary overlap
            const prev = accumulatedLines[accumulatedLines.length - 1];
            if (prev && line.startSec < prev.endSec) {
              const clampedStart = prev.endSec;
              const shiftedEnd = Math.max(clampedStart + 0.15, line.endSec);
              accumulatedLines.push({
                ...line,
                startSec: Number(clampedStart.toFixed(2)),
                endSec: Number(shiftedEnd.toFixed(2)),
              });
            } else {
              accumulatedLines.push(line);
            }
          }

          // Show completed chunks progressively as they arrive!
          if (accumulatedLines.length > 0) {
            const snapshot = [...accumulatedLines];
            setProject((prev) => ({
              ...prev,
              id:
                prev.id === 'sample-promo-reel'
                  ? `project-${Date.now()}`
                  : prev.id,
              lines: replaceExisting ? snapshot : [...prev.lines, ...partLines],
            }));
            setSelectedLineIds(snapshot.map((l) => l.id));
          }
        }

        if (lastWarning) {
          setTranscribeError(lastWarning);
          setTranscribeStatus(null);
        } else if (accumulatedLines.length === 0) {
          setTranscribeError('No spoken speech was detected in this video.');
          setTranscribeStatus(null);
        } else {
          const chunkSuffix =
            speechChunks.length > 1
              ? ` across ${speechChunks.length} synced segments`
              : '';
          setTranscribeStatus(
            `Generated ${accumulatedLines.length} synced Sinhala lines${chunkSuffix}${lastModel ? ` (${lastModel})` : ''}`
          );
        }
      } catch (err) {
        if (requestId !== activeTranscribeIdRef.current) return;
        const isAbort =
          err instanceof Error &&
          (err.name === 'AbortError' || err.name === 'TimeoutError');
        const msg = isAbort
          ? 'Transcription timed out — please try again (Gemini API was slow to respond).'
          : err instanceof Error
            ? err.message
            : 'Transcription request failed.';
        console.error('Transcription failed:', err);
        setTranscribeError(msg);
        setTranscribeStatus(null);
      } finally {
        if (requestId === activeTranscribeIdRef.current) {
          setIsTranscribing(false);
          transcribeAbortRef.current = null;
        }
      }
    },
    []
  );

  const handleUploadVideo = useCallback(
    (file: File) => {
      // Cancel any in-flight AI transcription from a previous file
      activeTranscribeIdRef.current += 1;
      transcribeAbortRef.current?.abort();
      transcribeAbortRef.current = null;
      setIsTranscribing(false);
      setTranscribeError(null);

      // Revoke previous blob URLs before loading a new video
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
      }
      handleClearProjectCleanedAudio();

      const url = URL.createObjectURL(file);
      videoUrlRef.current = url;
      setUploadedFile(file);

      const cleanTitle = file.name.replace(/\.[^.]+$/, '') || 'Untitled Reel';

      // Load the video cleanly WITHOUT auto-generating captions; clear sample placeholder lines
      setProject((prev) => {
        const isSample = prev.id === 'sample-promo-reel';
        return {
          ...prev,
          id: isSample ? `project-${Date.now()}` : prev.id,
          title: cleanTitle,
          videoUrl: url,
          lines: isSample ? [] : prev.lines,
        };
      });
      setSelectedLineIds((curr) =>
        project.id === 'sample-promo-reel' ? [] : curr
      );
      setTranscribeStatus(
        'Video loaded — choose AI Generate, Upload SRT, or Upload JSON to add captions.'
      );

      // Detect video duration via hidden <video> element (no auto-transcription)
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () => {
        const duration = video.duration;
        if (Number.isFinite(duration) && duration > 0) {
          setProject((prev) => ({
            ...prev,
            durationSec: duration,
          }));
        }
      };
      video.src = url;
    },
    [handleClearProjectCleanedAudio, project.id]
  );

  const handleImportSrtFile = useCallback((file: File) => {
    setTranscribeError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const content = String(reader.result ?? '');
        const lines = parseSrtToLines(content, {
          preset: 'karaoke',
          fontFamily: 'Noto Sans Sinhala',
          fontSize: 60,
          yOffsetPercent: 18,
          textColor: '#FFFFFF',
          highlightColor: '#FFD93D',
          strokeColor: '#000000',
        });
        if (lines.length === 0) {
          setTranscribeError('No valid subtitle entries found in this SRT file.');
          setTranscribeStatus(null);
          return;
        }
        setProject((prev) => ({
          ...prev,
          id: prev.id === 'sample-promo-reel' ? `project-${Date.now()}` : prev.id,
          lines,
        }));
        setSelectedLineIds(lines.map((l) => l.id));
        setTranscribeStatus(
          `Loaded ${lines.length} subtitle lines from ${file.name}`
        );
      } catch (err) {
        setTranscribeError(
          err instanceof Error ? err.message : 'Failed to parse SRT file.'
        );
        setTranscribeStatus(null);
      }
    };
    reader.onerror = () => {
      setTranscribeError('Failed to read SRT file.');
      setTranscribeStatus(null);
    };
    reader.readAsText(file);
  }, []);

  const handleImportJsonFile = useCallback((file: File) => {
    setTranscribeError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const content = String(reader.result ?? '');
        const imported = parseJsonToCaptionLines(content);
        setProject((prev) => ({
          ...prev,
          id: prev.id === 'sample-promo-reel' ? `project-${Date.now()}` : prev.id,
          title: prev.videoUrl ? prev.title : (imported.title ?? prev.title),
          aspectRatio: imported.aspectRatio ?? prev.aspectRatio,
          fps: imported.fps ?? prev.fps,
          durationSec:
            prev.videoUrl
              ? prev.durationSec
              : (imported.durationSec ??
                Math.max(
                  prev.durationSec,
                  imported.lines[imported.lines.length - 1]?.endSec ?? prev.durationSec
                )),
          lines: imported.lines,
        }));
        setSelectedLineIds(imported.lines.map((l) => l.id));
        setTranscribeStatus(
          `Loaded ${imported.lines.length} caption lines from ${file.name}`
        );
      } catch (err) {
        setTranscribeError(
          err instanceof Error ? err.message : 'Failed to parse JSON caption file.'
        );
        setTranscribeStatus(null);
      }
    };
    reader.onerror = () => {
      setTranscribeError('Failed to read JSON file.');
      setTranscribeStatus(null);
    };
    reader.readAsText(file);
  }, []);

  const handleChangeAspect = useCallback((aspect: AspectRatioMode) => {
    setProject((prev) => ({ ...prev, aspectRatio: aspect }));
  }, []);

  return (
    <main className="flex h-screen flex-col overflow-hidden bg-[#0f0f14]">
      {/* Top bar */}
      <header className="flex items-center justify-between border-b border-[#2a2a3e] bg-[#1a1a24] px-4 py-2">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#6c5ce7] text-sm font-bold text-white">
            සි
          </div>
          <div>
            <h1 className="text-sm font-semibold text-white">
              Sinhala Subtitle Studio
            </h1>
            <p className="text-[10px] text-[#4a4a6a]">
              by ZEESTUDIO · Auto Sinhala captions powered by Gemini
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-[#4a4a6a]">
          <button
            type="button"
            onClick={() => setIsNoiseReducerOpen(true)}
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
              cleanedAudioUrl
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-[#6c5ce7]/40 bg-[#6c5ce7]/15 text-[#d6d1ff] hover:bg-[#6c5ce7] hover:text-white'
            }`}
          >
            <AudioLines size={13} />
            <span>Voice Noise Reducer</span>
          </button>
          <span className="rounded bg-[#24243a] px-2 py-0.5 text-[#a0a0b8]">
            {project.aspectRatio}
          </span>
          <span>{project.lines.length} lines</span>
        </div>
      </header>

      {/* 3-pane workspace */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left — Subtitle Editor */}
        <div className="w-80 flex-shrink-0">
          <SubtitleEditorPane
            project={project}
            selectedLineIds={selectedLineIds}
            uploadedFile={uploadedFile}
            singlishEnabled={singlishEnabled}
            splitLevel={splitLevel}
            isTranscribing={isTranscribing}
            transcribeStatus={transcribeStatus}
            transcribeError={transcribeError}
            onSelectSingleLine={handleSelectSingleLine}
            onToggleLineSelection={handleToggleLineSelection}
            onSelectAllLines={handleSelectAllLines}
            onClearSelection={handleClearSelection}
            onChangeSplitLevel={handleChangeSplitLevel}
            onUpdateProject={handleUpdateProject}
            onToggleSinglish={() => setSinglishEnabled((p) => !p)}
            onTranscribeFile={(file) =>
              void transcribeMediaFile(file, project.durationSec, true)
            }
            onCancelTranscribe={handleCancelTranscribe}
            onImportSrtFile={handleImportSrtFile}
            onImportJsonFile={handleImportJsonFile}
          />
        </div>

        {/* Center — Preview Stage */}
        <div className="flex-1">
          <PreviewStagePane
            project={project}
            cleanedAudioUrl={cleanedAudioUrl || undefined}
            showSafeZones={showSafeZones}
            isTranscribing={isTranscribing}
            transcribeStatus={transcribeStatus}
            onToggleSafeZones={() => setShowSafeZones((p) => !p)}
            onOpenNoiseReducer={() => setIsNoiseReducerOpen(true)}
            onUploadVideo={handleUploadVideo}
            onChangeAspect={handleChangeAspect}
          />
        </div>

        {/* Right — Style Inspector */}
        <div className="w-80 flex-shrink-0">
          <StyleInspectorPane
            project={project}
            selectedLineIds={selectedLineIds}
            onSelectAllLines={handleSelectAllLines}
            onSelectSingleLine={handleSelectSingleLine}
            onUpdateProject={handleUpdateProject}
            onImportSrtFile={handleImportSrtFile}
            onImportJsonFile={handleImportJsonFile}
            onOpenExportModal={() => setIsExportModalOpen(true)}
          />
        </div>
      </div>

      {/* Export Modal */}
      <ExportModal
        project={project}
        uploadedFile={uploadedFile}
        cleanedAudioBuffer={cleanedAudioBuffer}
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
      />

      {/* Advanced Voice Noise Reducer Studio */}
      <NoiseReducerModal
        isOpen={isNoiseReducerOpen}
        projectVideoFile={uploadedFile}
        projectTitle={project.title}
        hasAppliedCleanVideoAudio={Boolean(cleanedAudioUrl)}
        onClose={() => setIsNoiseReducerOpen(false)}
        onApplyCleanedAudioToProject={handleApplyCleanedAudioToProject}
        onClearProjectCleanedAudio={handleClearProjectCleanedAudio}
      />
    </main>
  );
}
