'use client';

import React, { useState, useCallback, useEffect, useRef } from 'react';
import type { PlayerRef } from '@remotion/player';
import { AudioLines, Keyboard } from 'lucide-react';
import {
  DEFAULT_BOTTOM_FADE,
  type AspectRatioMode,
  type BottomFadeConfig,
  type CaptionLine,
  type VideoProject,
} from '@/types/caption';
import { SAMPLE_PROJECT } from '@/data/sampleProject';
import { extractChunkedAudioForTranscription } from '@/lib/audioExtractor';
import {
  resizeCaptionLinesForSelection,
  type CaptionSplitLevel,
} from '@/lib/captionChunker';
import { parseSrtToLines } from '@/lib/srtUtils';
import { parseJsonToCaptionLines } from '@/lib/captionJsonImport';
import SubtitleEditorPane from '@/components/editor/SubtitleEditorPane';
import PreviewStagePane from '@/components/editor/PreviewStagePane';
import StyleInspectorPane from '@/components/editor/StyleInspectorPane';
import ExportModal from '@/components/editor/ExportModal';
import NoiseReducerModal from '@/components/editor/NoiseReducerModal';
import ShortcutsModal from '@/components/editor/ShortcutsModal';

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
  const [selectedWordIds, setSelectedWordIds] = useState<string[]>([]);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [singlishEnabled, setSinglishEnabled] = useState(false);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [showFadeTrimPanel, setShowFadeTrimPanel] = useState(true);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isNoiseReducerOpen, setIsNoiseReducerOpen] = useState(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [shortcutToast, setShortcutToast] = useState<string | null>(null);
  const [cleanedAudioUrl, setCleanedAudioUrl] = useState<string>('');
  const [cleanedAudioBuffer, setCleanedAudioBuffer] =
    useState<AudioBuffer | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeStatus, setTranscribeStatus] = useState<string | null>(null);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [splitLevel, setSplitLevel] = useState<CaptionSplitLevel>(3);

  // Keep refs for active object URLs & player control
  const playerRef = useRef<PlayerRef>(null);
  const toastTimerRef = useRef<number | null>(null);
  const videoUrlRef = useRef<string>('');
  const cleanedAudioUrlRef = useRef<string>('');
  const activeTranscribeIdRef = useRef<number>(0);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const splitLevelRef = useRef<CaptionSplitLevel>(splitLevel);
  splitLevelRef.current = splitLevel;
  const selectedLineIdsRef = useRef<string[]>(selectedLineIds);
  selectedLineIdsRef.current = selectedLineIds;
  const projectRef = useRef<VideoProject>(project);
  projectRef.current = project;
  const currentSecRef = useRef<number>(currentSec);
  currentSecRef.current = currentSec;

  const showToast = useCallback((msg: string) => {
    setShortcutToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setShortcutToast(null);
      toastTimerRef.current = null;
    }, 1350);
  }, []);

  const handleSeekToSec = useCallback((sec: number) => {
    const p = projectRef.current;
    const clampedSec = Math.max(0, Math.min(p.durationSec, sec));
    const frame = Math.round(clampedSec * p.fps);
    playerRef.current?.seekTo(frame);
    setCurrentSec(clampedSec);
  }, []);

  const handleCancelTranscribe = useCallback(() => {
    activeTranscribeIdRef.current += 1;
    transcribeAbortRef.current?.abort();
    transcribeAbortRef.current = null;
    setIsTranscribing(false);
    setTranscribeStatus('Caption generation cancelled.');
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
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
    setSelectedWordIds([]);
  }, []);

  const handleToggleLineSelection = useCallback((id: string) => {
    setSelectedWordIds([]);
    setSelectedLineIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleSelectAllLines = useCallback(() => {
    setSelectedWordIds([]);
    setSelectedLineIds(project.lines.map((l) => l.id));
  }, [project.lines]);

  const handleClearSelection = useCallback(() => {
    setSelectedLineIds([]);
    setSelectedWordIds([]);
  }, []);

  const handleSelectWordInLine = useCallback(
    (lineId: string, wordId: string, multi = false) => {
      setSelectedLineIds([lineId]);
      setSelectedWordIds((prev) => {
        if (multi) {
          return prev.includes(wordId)
            ? prev.filter((id) => id !== wordId)
            : [...prev, wordId];
        }
        return prev.length === 1 && prev[0] === wordId ? [] : [wordId];
      });
    },
    []
  );

  const handleClearWordSelection = useCallback(() => {
    setSelectedWordIds([]);
  }, []);

  const handleChangeSplitLevel = useCallback((level: CaptionSplitLevel) => {
    setSplitLevel(level);
    setProject((prev) => {
      if (prev.lines.length === 0) return prev;
      const { lines: nextLines, nextSelectedIds } =
        resizeCaptionLinesForSelection(
          prev.lines,
          selectedLineIdsRef.current,
          level
        );
      setSelectedLineIds(nextSelectedIds);
      return {
        ...prev,
        lines: nextLines,
      };
    });
  }, []);

  const handleResizeLineWordCount = useCallback(
    (lineId: string, targetWords: number) => {
      setProject((prev) => {
        if (prev.lines.length === 0) return prev;
        const { lines: nextLines, nextSelectedIds } =
          resizeCaptionLinesForSelection(prev.lines, [lineId], targetWords);
        setSelectedLineIds(nextSelectedIds);
        return {
          ...prev,
          lines: nextLines,
        };
      });
    },
    []
  );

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
          bottomFade: imported.bottomFade ?? prev.bottomFade,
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

  const handleUpdateBottomFade = useCallback(
    (updates: Partial<BottomFadeConfig>) => {
      setProject((prev) => ({
        ...prev,
        bottomFade: {
          ...(prev.bottomFade ?? DEFAULT_BOTTOM_FADE),
          ...updates,
        },
      }));
    },
    []
  );

  // ── Global Studio Keyboard Shortcuts (safely disabled while typing in inputs/editable text) ──
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (target.isContentEditable) return true;
      return Boolean(target.closest('[contenteditable="true"]'));
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key;
      const lower = key.toLowerCase();

      // Always allow Esc to close open modals or exit editing
      if (key === 'Escape') {
        if (isShortcutsModalOpen) {
          e.preventDefault();
          setIsShortcutsModalOpen(false);
          return;
        }
        if (isExportModalOpen) {
          e.preventDefault();
          setIsExportModalOpen(false);
          return;
        }
        if (isNoiseReducerOpen) {
          e.preventDefault();
          setIsNoiseReducerOpen(false);
          return;
        }
        if (isTypingTarget(e.target) && e.target instanceof HTMLElement) {
          e.target.blur();
          return;
        }
        if (selectedLineIdsRef.current.length > 0) {
          setSelectedLineIds([]);
          showToast('Selection cleared');
        }
        return;
      }

      // Cmd/Ctrl + E opens Export MP4 modal even while editing
      if (mod && lower === 'e') {
        e.preventDefault();
        setIsExportModalOpen(true);
        return;
      }

      // Never intercept regular keys when typing text or when a modal is open
      if (
        isTypingTarget(e.target) ||
        isExportModalOpen ||
        isNoiseReducerOpen
      ) {
        return;
      }

      // '?' opens or closes the Keyboard Shortcuts cheatsheet
      if (key === '?' || (e.shiftKey && key === '/')) {
        e.preventDefault();
        setIsShortcutsModalOpen((prev) => !prev);
        return;
      }

      if (isShortcutsModalOpen) return;

      const proj = projectRef.current;
      const player = playerRef.current;

      // Cmd/Ctrl + A: Select all subtitle lines
      if (mod && lower === 'a') {
        if (proj.lines.length > 0) {
          e.preventDefault();
          setSelectedLineIds(proj.lines.map((l) => l.id));
          showToast(`Selected all ${proj.lines.length} lines`);
        }
        return;
      }

      if (mod || e.altKey) return;

      // Space: Play / Pause video preview
      if (key === ' ') {
        e.preventDefault();
        if (player) {
          const wasPlaying = player.isPlaying();
          player.toggle();
          showToast(wasPlaying ? 'Paused' : 'Playing');
        }
        return;
      }

      // Left / Right Arrow: Step 1 frame (Shift = ±1.0s)
      if (key === 'ArrowLeft' || key === 'ArrowRight') {
        e.preventDefault();
        const dir = key === 'ArrowRight' ? 1 : -1;
        const deltaSec = e.shiftKey ? dir * 1.0 : dir / Math.max(1, proj.fps);
        const currFrame = player?.getCurrentFrame();
        const baseSec =
          currFrame !== undefined
            ? currFrame / Math.max(1, proj.fps)
            : currentSecRef.current;
        const nextSec = Math.max(0, Math.min(proj.durationSec, baseSec + deltaSec));
        handleSeekToSec(nextSec);
        showToast(
          e.shiftKey
            ? `${dir > 0 ? '+1.0s' : '-1.0s'} (${nextSec.toFixed(1)}s)`
            : `${dir > 0 ? '+1 frame' : '-1 frame'}`
        );
        return;
      }

      // J / K / L: NLE shuttle controls (-2s / Pause / +2s)
      if (lower === 'j' || lower === 'k' || lower === 'l') {
        e.preventDefault();
        if (lower === 'k') {
          player?.pause();
          showToast('Paused');
          return;
        }
        const delta = lower === 'l' ? 2 : -2;
        const currFrame = player?.getCurrentFrame();
        const baseSec =
          currFrame !== undefined
            ? currFrame / Math.max(1, proj.fps)
            : currentSecRef.current;
        const nextSec = Math.max(0, Math.min(proj.durationSec, baseSec + delta));
        handleSeekToSec(nextSec);
        showToast(`${delta > 0 ? '+2s' : '-2s'} (${nextSec.toFixed(1)}s)`);
        return;
      }

      // M: Mute / Unmute preview audio
      if (lower === 'm') {
        e.preventDefault();
        if (player) {
          if (player.isMuted()) {
            player.unmute();
            showToast('Audio Unmuted');
          } else {
            player.mute();
            showToast('Audio Muted');
          }
        }
        return;
      }

      // Up / Down Arrow: Select previous / next subtitle line & jump preview to it
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        if (proj.lines.length === 0) return;
        e.preventDefault();
        const currIds = selectedLineIdsRef.current;
        const currIdx =
          currIds.length > 0
            ? proj.lines.findIndex((l) => l.id === currIds[0])
            : -1;
        const nextIdx =
          key === 'ArrowDown'
            ? Math.min(proj.lines.length - 1, currIdx + 1)
            : Math.max(0, currIdx <= 0 ? 0 : currIdx - 1);
        const target = proj.lines[nextIdx];
        if (target) {
          setSelectedLineIds([target.id]);
          handleSeekToSec(target.startSec);
          showToast(`Line ${nextIdx + 1} / ${proj.lines.length}`);
        }
        return;
      }

      // H / V: Switch selected line(s) word popup flow to Horizontal / Vertical
      if (lower === 'h' || lower === 'v') {
        const ids = selectedLineIdsRef.current;
        if (ids.length === 0) return;
        e.preventDefault();
        const layout = lower === 'v' ? 'vertical' : 'horizontal';
        const targetSet = new Set(ids);
        setProject((prev) => ({
          ...prev,
          lines: prev.lines.map((l) =>
            targetSet.has(l.id) ? { ...l, wordLayout: layout } : l
          ),
        }));
        showToast(
          layout === 'vertical'
            ? 'Word Flow: Vertical Stack'
            : 'Word Flow: Horizontal'
        );
        return;
      }

      // [ / ]: Nudge selected caption timing -0.1s / +0.1s
      if (key === '[' || key === ']') {
        if (proj.lines.length === 0) return;
        e.preventDefault();
        const delta = key === ']' ? 0.1 : -0.1;
        const ids = selectedLineIdsRef.current;
        const targetSet =
          ids.length > 0
            ? new Set(ids)
            : new Set(proj.lines.map((l) => l.id));
        setProject((prev) => ({
          ...prev,
          lines: prev.lines.map((l) => {
            if (!targetSet.has(l.id)) return l;
            const nextStart = Math.max(0, Number((l.startSec + delta).toFixed(2)));
            const dur = Math.max(0.15, l.endSec - l.startSec);
            const nextEnd = Number((nextStart + dur).toFixed(2));
            const actualDelta = nextStart - l.startSec;
            return {
              ...l,
              startSec: nextStart,
              endSec: nextEnd,
              words: l.words.map((w) => ({
                ...w,
                startSec: Math.max(0, Number((w.startSec + actualDelta).toFixed(3))),
                endSec: Math.max(0.05, Number((w.endSec + actualDelta).toFixed(3))),
              })),
            };
          }),
        }));
        showToast(`Timing ${delta > 0 ? '+0.1s' : '-0.1s'}`);
        return;
      }

      // N: Add new subtitle line
      if (lower === 'n') {
        e.preventDefault();
        const lastLine = proj.lines[proj.lines.length - 1];
        const startSec = lastLine ? lastLine.endSec + 0.5 : 0;
        const endSec = startSec + 2.5;
        const lineId = `line-${Date.now()}`;
        const newLine: CaptionLine = {
          id: lineId,
          startSec,
          endSec,
          words: [
            {
              id: `${lineId}-w0`,
              text: 'නව',
              startSec,
              endSec: startSec + 1.25,
            },
            {
              id: `${lineId}-w1`,
              text: 'පේළිය',
              startSec: startSec + 1.25,
              endSec,
            },
          ],
          preset: lastLine?.preset ?? 'pop',
          stylePresetId: lastLine?.stylePresetId,
          stylePreset: lastLine?.stylePreset,
          bilingualAnimation: lastLine?.bilingualAnimation,
          wordLayout: lastLine?.wordLayout ?? 'horizontal',
          blockTheme: lastLine?.blockTheme,
          tiltAngle: lastLine?.tiltAngle,
          sinhalaGuard: lastLine?.sinhalaGuard ?? true,
          strikethroughEnabled: lastLine?.strikethroughEnabled,
          calloutDirection: lastLine?.calloutDirection,
          lowerThirdBanner: lastLine?.lowerThirdBanner,
          timingMode: lastLine?.timingMode,
          fontFamily: lastLine?.fontFamily ?? 'Noto Sans Sinhala',
          fontSize: lastLine?.fontSize ?? 60,
          yOffsetPercent: lastLine?.yOffsetPercent ?? 15,
          textColor: lastLine?.textColor ?? '#FFFFFF',
          highlightColor: lastLine?.highlightColor ?? '#FFD93D',
          strokeColor: lastLine?.strokeColor ?? '#000000',
          strokeWidth: lastLine?.strokeWidth ?? 2,
          backgroundColor: lastLine?.backgroundColor ?? '#000000',
          backgroundOpacity: lastLine?.backgroundOpacity ?? 0,
          shadowEnabled: lastLine?.shadowEnabled ?? true,
          textAlign: lastLine?.textAlign ?? 'center',
          wordSpacing: lastLine?.wordSpacing ?? 0.35,
          letterSpacing: lastLine?.letterSpacing ?? 0,
          lineSpacing: lastLine?.lineSpacing ?? 1.25,
          depthEffect: lastLine?.depthEffect ?? false,
          depthThreshold: lastLine?.depthThreshold ?? 0.45,
        };
        setProject((prev) => ({ ...prev, lines: [...prev.lines, newLine] }));
        setSelectedLineIds([lineId]);
        handleSeekToSec(startSec);
        showToast('Added new subtitle line');
        return;
      }

      // Delete / Backspace: Remove selected subtitle line(s)
      if (key === 'Delete' || key === 'Backspace') {
        const ids = selectedLineIdsRef.current;
        if (ids.length === 0) return;
        e.preventDefault();
        const delSet = new Set(ids);
        setProject((prev) => ({
          ...prev,
          lines: prev.lines.filter((l) => !delSet.has(l.id)),
        }));
        setSelectedLineIds([]);
        showToast(`Deleted ${ids.length} ${ids.length === 1 ? 'line' : 'lines'}`);
        return;
      }

      // F: Toggle Bottom Color Fade ON / OFF
      if (lower === 'f') {
        e.preventDefault();
        const nextEnabled = !(proj.bottomFade?.enabled ?? false);
        handleUpdateBottomFade({ enabled: nextEnabled });
        showToast(`Bottom Color Fade: ${nextEnabled ? 'ON' : 'OFF'}`);
        return;
      }

      // T: Show / Hide Bottom Fade Trim panel
      if (lower === 't') {
        e.preventDefault();
        setShowFadeTrimPanel((prev) => {
          const next = !prev;
          showToast(`Fade Trim Panel: ${next ? 'Shown' : 'Hidden'}`);
          return next;
        });
        return;
      }

      // I / O: Snap Bottom Color Fade In / Out boundary to current playhead
      if (lower === 'i' || lower === 'o') {
        const bf = proj.bottomFade ?? DEFAULT_BOTTOM_FADE;
        if (!bf.enabled) {
          showToast('Turn on Bottom Fade (F) to trim In/Out');
          return;
        }
        e.preventDefault();
        const playSec = Number(
          Math.max(0, Math.min(proj.durationSec, currentSecRef.current)).toFixed(2)
        );
        const existingRanges =
          bf.ranges && bf.ranges.length > 0
            ? bf.ranges
            : [{ id: `fade-${Date.now()}`, startSec: 0, endSec: proj.durationSec }];
        // Pick range containing playhead, or the last range
        const targetRange =
          existingRanges.find(
            (r) => playSec >= r.startSec && playSec <= r.endSec
          ) ?? existingRanges[existingRanges.length - 1];
        const nextRanges = existingRanges.map((r) => {
          if (r.id !== targetRange.id) return r;
          if (lower === 'i') {
            return {
              ...r,
              startSec: Math.min(playSec, Math.max(0, Number((r.endSec - 0.2).toFixed(2)))),
            };
          }
          return {
            ...r,
            endSec: Math.max(
              playSec,
              Math.min(proj.durationSec, Number((r.startSec + 0.2).toFixed(2)))
            ),
          };
        });
        handleUpdateBottomFade({ ranges: nextRanges });
        showToast(
          lower === 'i'
            ? `Fade In set to ${playSec.toFixed(1)}s`
            : `Fade Out set to ${playSec.toFixed(1)}s`
        );
        return;
      }

      // G: Toggle Safe Zone guides
      if (lower === 'g') {
        e.preventDefault();
        setShowSafeZones((prev) => {
          const next = !prev;
          showToast(`Safe Zones: ${next ? 'ON' : 'OFF'}`);
          return next;
        });
        return;
      }

      // S: Toggle Singlish typing mode
      if (lower === 's') {
        e.preventDefault();
        setSinglishEnabled((prev) => {
          const next = !prev;
          showToast(`Singlish Mode: ${next ? 'ON' : 'OFF'}`);
          return next;
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handleSeekToSec,
    handleUpdateBottomFade,
    isExportModalOpen,
    isNoiseReducerOpen,
    isShortcutsModalOpen,
    showToast,
  ]);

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
            onClick={() => setIsShortcutsModalOpen(true)}
            title="Keyboard shortcuts (?)"
            className="flex items-center gap-1.5 rounded-md border border-[#2a2a3e] bg-[#24243a] px-2.5 py-1 text-xs font-medium text-[#c0c0d8] transition-colors hover:border-[#6c5ce7] hover:text-white"
          >
            <Keyboard size={13} className="text-[#8b7ef8]" />
            <span>Shortcuts</span>
            <kbd className="rounded bg-[#14141e] px-1 font-mono text-[10px] text-[#a0a0b8]">
              ?
            </kbd>
          </button>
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
            selectedWordIds={selectedWordIds}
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
            onSelectWordInLine={handleSelectWordInLine}
            onClearWordSelection={handleClearWordSelection}
            onChangeSplitLevel={handleChangeSplitLevel}
            onResizeLineWordCount={handleResizeLineWordCount}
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
            playerRef={playerRef}
            currentSec={currentSec}
            onCurrentSecChange={setCurrentSec}
            onSeekToSec={handleSeekToSec}
            cleanedAudioUrl={cleanedAudioUrl || undefined}
            showSafeZones={showSafeZones}
            showFadeTrimPanel={showFadeTrimPanel}
            shortcutToast={shortcutToast}
            isTranscribing={isTranscribing}
            transcribeStatus={transcribeStatus}
            onToggleSafeZones={() => setShowSafeZones((p) => !p)}
            onToggleFadeTrimPanel={() => setShowFadeTrimPanel((p) => !p)}
            onOpenNoiseReducer={() => setIsNoiseReducerOpen(true)}
            onUploadVideo={handleUploadVideo}
            onChangeAspect={handleChangeAspect}
            onUpdateBottomFade={handleUpdateBottomFade}
          />
        </div>

        {/* Right — Style Inspector */}
        <div className="w-80 flex-shrink-0">
          <StyleInspectorPane
            project={project}
            selectedLineIds={selectedLineIds}
            selectedWordIds={selectedWordIds}
            showFadeTrimPanel={showFadeTrimPanel}
            onToggleFadeTrimPanel={() => setShowFadeTrimPanel((p) => !p)}
            onSelectAllLines={handleSelectAllLines}
            onSelectSingleLine={handleSelectSingleLine}
            onSelectWordInLine={handleSelectWordInLine}
            onClearWordSelection={handleClearWordSelection}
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
      {/* Keyboard Shortcuts Cheatsheet Modal */}
      <ShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={() => setIsShortcutsModalOpen(false)}
      />
    </main>
  );
}
