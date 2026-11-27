'use client';

import React, { useState, useCallback, useEffect, useRef } from 'react';
import type {
  AspectRatioMode,
  CaptionLine,
  VideoProject,
} from '@/types/caption';
import { SAMPLE_PROJECT } from '@/data/sampleProject';
import { extractAudioForTranscription } from '@/lib/audioExtractor';
import {
  regroupCaptionLines,
  type CaptionSplitLevel,
} from '@/lib/captionChunker';
import SubtitleEditorPane from '@/components/editor/SubtitleEditorPane';
import PreviewStagePane from '@/components/editor/PreviewStagePane';
import StyleInspectorPane from '@/components/editor/StyleInspectorPane';
import ExportModal from '@/components/editor/ExportModal';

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
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeStatus, setTranscribeStatus] = useState<string | null>(null);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [splitLevel, setSplitLevel] = useState<CaptionSplitLevel>(3);

  // Keep a ref for the active object URL to revoke on new upload or unmount
  const videoUrlRef = useRef<string>('');
  const activeTranscribeIdRef = useRef<number>(0);
  const splitLevelRef = useRef<CaptionSplitLevel>(splitLevel);
  splitLevelRef.current = splitLevel;

  useEffect(() => {
    return () => {
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
      }
    };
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
      const requestId = ++activeTranscribeIdRef.current;
      setIsTranscribing(true);
      setTranscribeError(null);
      setTranscribeStatus('Extracting audio track…');

      try {
        const audioFile = await extractAudioForTranscription(file);
        if (requestId !== activeTranscribeIdRef.current) return;

        setTranscribeStatus('Generating Sinhala subtitles with Gemini…');
        const formData = new FormData();
        formData.append('file', audioFile);
        formData.append('maxWordsPerLine', String(splitLevelRef.current));
        if (durationSec && Number.isFinite(durationSec) && durationSec > 0) {
          formData.append('durationSec', String(durationSec));
        }

        const res = await fetch('/api/transcribe', {
          method: 'POST',
          body: formData,
        });

        const data = (await res.json()) as TranscribeApiResponse;
        if (requestId !== activeTranscribeIdRef.current) return;

        if (!res.ok || data.error) {
          setTranscribeError(
            data.error || `Transcription failed (HTTP ${res.status})`
          );
          setTranscribeStatus(null);
          return;
        }

        const newLines = data.lines ?? [];
        if (newLines.length > 0) {
          setProject((prev) => ({
            ...prev,
            lines: replaceExisting ? newLines : [...prev.lines, ...newLines],
          }));
          // Select all generated lines so the user can style the whole video immediately
          setSelectedLineIds(newLines.map((l) => l.id));
        }

        if (data.warning) {
          setTranscribeError(data.warning);
          setTranscribeStatus(null);
        } else {
          setTranscribeStatus(
            `Generated ${newLines.length} Sinhala subtitle lines${data.model ? ` (${data.model})` : ''}`
          );
        }
      } catch (err) {
        if (requestId !== activeTranscribeIdRef.current) return;
        const msg =
          err instanceof Error ? err.message : 'Transcription request failed.';
        console.error('Transcription failed:', err);
        setTranscribeError(msg);
        setTranscribeStatus(null);
      } finally {
        if (requestId === activeTranscribeIdRef.current) {
          setIsTranscribing(false);
        }
      }
    },
    []
  );

  const handleUploadVideo = useCallback(
    (file: File) => {
      // Revoke previous blob URL before creating a new one
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
      }

      const url = URL.createObjectURL(file);
      videoUrlRef.current = url;
      setUploadedFile(file);

      const cleanTitle = file.name.replace(/\.[^.]+$/, '') || 'Untitled Reel';

      // Immediately update videoUrl so Player loads right away
      setProject((prev) => ({
        ...prev,
        title: cleanTitle,
        videoUrl: url,
      }));

      // Detect video duration via hidden <video> element, then auto-transcribe in Sinhala
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () => {
        const duration = video.duration;
        const validDuration =
          Number.isFinite(duration) && duration > 0 ? duration : undefined;
        if (validDuration) {
          setProject((prev) => ({
            ...prev,
            durationSec: validDuration,
          }));
        }
        void transcribeMediaFile(file, validDuration, true);
      };
      video.onerror = () => {
        // Still auto-transcribe even if metadata failed
        void transcribeMediaFile(file, undefined, true);
      };
      video.src = url;
    },
    [transcribeMediaFile]
  );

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
          />
        </div>

        {/* Center — Preview Stage */}
        <div className="flex-1">
          <PreviewStagePane
            project={project}
            showSafeZones={showSafeZones}
            isTranscribing={isTranscribing}
            transcribeStatus={transcribeStatus}
            onToggleSafeZones={() => setShowSafeZones((p) => !p)}
            onUploadVideo={handleUploadVideo}
            onChangeAspect={handleChangeAspect}
          />
        </div>

        {/* Right — Style Inspector */}
        <div className="w-72 flex-shrink-0">
          <StyleInspectorPane
            project={project}
            selectedLineIds={selectedLineIds}
            onSelectAllLines={handleSelectAllLines}
            onSelectSingleLine={handleSelectSingleLine}
            onUpdateProject={handleUpdateProject}
            onOpenExportModal={() => setIsExportModalOpen(true)}
          />
        </div>
      </div>

      {/* Export Modal */}
      <ExportModal
        project={project}
        uploadedFile={uploadedFile}
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
      />
    </main>
  );
}
