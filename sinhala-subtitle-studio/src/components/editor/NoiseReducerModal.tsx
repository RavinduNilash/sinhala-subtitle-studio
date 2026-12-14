'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  X,
  Upload,
  Play,
  Pause,
  RotateCcw,
  Download,
  Sparkles,
  Sliders,
  Volume2,
  Waves,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Scissors,
  Film,
  AudioLines,
} from 'lucide-react';
import {
  DEFAULT_NOISE_REDUCER_SETTINGS,
  NOISE_REDUCER_PRESETS,
  type HumFrequencyMode,
  type NoisePrintRegion,
  type NoiseReducerSettings,
  type NoiseReductionResult,
} from '@/types/audioNoiseReducer';
import {
  computeWaveformPeaks,
  processAudioNoiseReduction,
} from '@/lib/audioNoiseReducer';
import {
  decodeMediaFileToAudioBuffer,
  encodeAudioBufferToWav,
  formatAudioTime,
  type WavBitDepth,
} from '@/lib/audioWavEncoder';

interface NoiseReducerModalProps {
  isOpen: boolean;
  projectVideoFile: File | null;
  projectTitle: string;
  hasAppliedCleanVideoAudio: boolean;
  onClose: () => void;
  onApplyCleanedAudioToProject: (payload: {
    buffer: AudioBuffer;
    wavBlob: Blob;
    settings: NoiseReducerSettings;
  }) => void;
  onClearProjectCleanedAudio: () => void;
}

type ListenMode = 'cleaned' | 'original';
type SettingsTab = 'denoise' | 'filters' | 'polish';

const NoiseReducerModal: React.FC<NoiseReducerModalProps> = ({
  isOpen,
  projectVideoFile,
  projectTitle,
  hasAppliedCleanVideoAudio,
  onClose,
  onApplyCleanedAudioToProject,
  onClearProjectCleanedAudio,
}) => {
  // Audio source & processing state
  const [sourceName, setSourceName] = useState<string>('');
  const [sourceBuffer, setSourceBuffer] = useState<AudioBuffer | null>(null);
  const [originalPeaks, setOriginalPeaks] = useState<Float32Array | null>(null);
  const [result, setResult] = useState<NoiseReductionResult | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processProgress, setProcessProgress] = useState(0);
  const [processStage, setProcessStage] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedBanner, setAppliedBanner] = useState(false);

  // Settings state
  const [settings, setSettings] = useState<NoiseReducerSettings>(
    DEFAULT_NOISE_REDUCER_SETTINGS
  );
  const [activePresetId, setActivePresetId] =
    useState<string>('voice-note-rustle');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('denoise');
  const [hasUnprocessedChanges, setHasUnprocessedChanges] = useState(false);
  const [bitDepth, setBitDepth] = useState<WavBitDepth>(16);
  const [exportMono, setExportMono] = useState(false);

  // Waveform & playback state
  const [listenMode, setListenMode] = useState<ListenMode>('cleaned');
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [selectingNoisePrint, setSelectingNoisePrint] = useState(false);
  const [dragRegion, setDragRegion] = useState<NoisePrintRegion | null>(null);

  // Refs for Web Audio playback & canvas
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const playStartCtxTimeRef = useRef<number>(0);
  const playOffsetSecRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const isPlayingRef = useRef<boolean>(false);
  const dragStartSecRef = useRef<number | null>(null);
  const processRunIdRef = useRef<number>(0);

  const durationSec = sourceBuffer?.duration ?? 0;

  // ── Web Audio Playback Engine (seamless A/B switching) ───────────
  const stopPlayback = useCallback((keepPlayhead = true) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.onended = null;
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch {
        // Already stopped
      }
      sourceNodeRef.current = null;
    }
    if (keepPlayhead && isPlayingRef.current && audioCtxRef.current) {
      const elapsed =
        audioCtxRef.current.currentTime - playStartCtxTimeRef.current;
      playOffsetSecRef.current = Math.max(0, playOffsetSecRef.current + elapsed);
      setPlayheadSec(playOffsetSecRef.current);
    }
    isPlayingRef.current = false;
    setIsPlaying(false);
  }, []);

  const startPlayback = useCallback(
    (mode: ListenMode, fromSec: number) => {
      const bufferToPlay =
        mode === 'cleaned' && result?.cleanedBuffer
          ? result.cleanedBuffer
          : sourceBuffer;
      if (!bufferToPlay) return;

      stopPlayback(false);

      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioContextCtor) return;

      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioContextCtor();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      const clampedStart =
        fromSec >= bufferToPlay.duration - 0.05 ? 0 : Math.max(0, fromSec);

      const node = ctx.createBufferSource();
      node.buffer = bufferToPlay;
      node.connect(ctx.destination);
      node.onended = () => {
        if (sourceNodeRef.current === node) {
          sourceNodeRef.current = null;
          isPlayingRef.current = false;
          setIsPlaying(false);
          playOffsetSecRef.current = 0;
          setPlayheadSec(0);
          if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
        }
      };

      playStartCtxTimeRef.current = ctx.currentTime;
      playOffsetSecRef.current = clampedStart;
      sourceNodeRef.current = node;
      isPlayingRef.current = true;
      setIsPlaying(true);
      node.start(0, clampedStart);

      const tick = () => {
        if (!isPlayingRef.current || !audioCtxRef.current) return;
        const pos = Math.min(
          bufferToPlay.duration,
          playOffsetSecRef.current +
            (audioCtxRef.current.currentTime - playStartCtxTimeRef.current)
        );
        setPlayheadSec(pos);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [result, sourceBuffer, stopPlayback]
  );

  const togglePlayPause = useCallback(() => {
    if (isPlayingRef.current) {
      stopPlayback(true);
    } else {
      startPlayback(listenMode, playOffsetSecRef.current);
    }
  }, [listenMode, startPlayback, stopPlayback]);

  const switchListenMode = useCallback(
    (nextMode: ListenMode) => {
      setListenMode(nextMode);
      if (isPlayingRef.current && audioCtxRef.current) {
        const currentPos =
          playOffsetSecRef.current +
          (audioCtxRef.current.currentTime - playStartCtxTimeRef.current);
        startPlayback(nextMode, currentPos);
      }
    },
    [startPlayback]
  );

  // Stop playback when modal closes or unmounts
  useEffect(() => {
    if (!isOpen) {
      stopPlayback(false);
    }
  }, [isOpen, stopPlayback]);

  useEffect(() => {
    return () => {
      stopPlayback(false);
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined);
      }
    };
  }, [stopPlayback]);

  // ── Core Processing Runner ───────────────────────────────────────
  const runNoiseReduction = useCallback(
    async (buf: AudioBuffer, activeSettings: NoiseReducerSettings) => {
      const runId = ++processRunIdRef.current;
      stopPlayback(true);
      setIsProcessing(true);
      setErrorMsg(null);
      setProcessProgress(2);
      setProcessStage('Starting spectral noise engine…');

      try {
        const output = await processAudioNoiseReduction(
          buf,
          activeSettings,
          (pct, stage) => {
            if (runId !== processRunIdRef.current) return;
            setProcessProgress(pct);
            setProcessStage(stage);
          }
        );
        if (runId !== processRunIdRef.current) return;
        setResult(output);
        setOriginalPeaks(output.originalPeaks);
        setHasUnprocessedChanges(false);
        setListenMode('cleaned');
      } catch (err) {
        if (runId !== processRunIdRef.current) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Noise reduction failed.'
        );
      } finally {
        if (runId === processRunIdRef.current) {
          setIsProcessing(false);
        }
      }
    },
    [stopPlayback]
  );

  // ── Load Media File (Audio or Video) ─────────────────────────────
  const loadMediaSource = useCallback(
    async (file: File, label?: string) => {
      stopPlayback(false);
      setIsLoadingFile(true);
      setErrorMsg(null);
      setAppliedBanner(false);
      setPlayheadSec(0);
      playOffsetSecRef.current = 0;

      try {
        const decoded = await decodeMediaFileToAudioBuffer(file);
        const peaks = computeWaveformPeaks(decoded);
        const nextSettings: NoiseReducerSettings = {
          ...settings,
          noisePrintRegion: null,
        };
        setSourceName(label || file.name);
        setSourceBuffer(decoded);
        setOriginalPeaks(peaks);
        setResult(null);
        setSettings(nextSettings);
        await runNoiseReduction(decoded, nextSettings);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Could not decode audio from this file.'
        );
      } finally {
        setIsLoadingFile(false);
      }
    },
    [runNoiseReduction, settings, stopPlayback]
  );

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        void loadMediaSource(file);
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    [loadMediaSource]
  );

  const handleDropFile = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const file = e.dataTransfer.files?.[0];
      if (file) {
        void loadMediaSource(file);
      }
    },
    [loadMediaSource]
  );

  // ── Settings Mutators ────────────────────────────────────────────
  const updateSetting = useCallback(
    <K extends keyof NoiseReducerSettings>(
      key: K,
      value: NoiseReducerSettings[K]
    ) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
      setHasUnprocessedChanges(true);
      setAppliedBanner(false);
    },
    []
  );

  const applyPreset = useCallback(
    (presetId: string) => {
      const preset = NOISE_REDUCER_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      setActivePresetId(preset.id);
      const next: NoiseReducerSettings = {
        ...preset.settings,
        noisePrintRegion: settings.noisePrintRegion,
      };
      setSettings(next);
      setHasUnprocessedChanges(true);
      setAppliedBanner(false);
      if (sourceBuffer && !isProcessing) {
        void runNoiseReduction(sourceBuffer, next);
      }
    },
    [isProcessing, runNoiseReduction, settings.noisePrintRegion, sourceBuffer]
  );

  const resetSettings = useCallback(() => {
    setActivePresetId('voice-note-rustle');
    const next: NoiseReducerSettings = {
      ...DEFAULT_NOISE_REDUCER_SETTINGS,
      noisePrintRegion: null,
    };
    setSettings(next);
    setHasUnprocessedChanges(true);
    setAppliedBanner(false);
  }, []);

  // ── Waveform Canvas Rendering ────────────────────────────────────
  const visibleNoiseRegion = dragRegion ?? settings.noisePrintRegion;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, Math.round(rect.width));
    const h = Math.max(96, Math.round(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#0b0b12';
    ctx.fillRect(0, 0, w, h);

    // Subtle horizontal gridlines
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    [0.25, 0.5, 0.75].forEach((ratio) => {
      const y = Math.round(h * ratio) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    });

    const midY = h / 2;
    const maxAmpH = h * 0.44;

    // Noise Print region highlight
    if (visibleNoiseRegion && durationSec > 0) {
      const x1 = (visibleNoiseRegion.startSec / durationSec) * w;
      const x2 = (visibleNoiseRegion.endSec / durationSec) * w;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(x1, 0, Math.max(2, x2 - x1), h);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x1, 0.75, Math.max(2, x2 - x1), h - 1.5);
    }

    const drawPeaks = (peaks: Float32Array, fillStyle: string) => {
      const n = peaks.length;
      const barW = w / n;
      ctx.fillStyle = fillStyle;
      for (let i = 0; i < n; i++) {
        const amp = Math.min(1, peaks[i]);
        const barH = Math.max(1.5, amp * maxAmpH);
        const x = i * barW;
        ctx.fillRect(x, midY - barH, Math.max(1, barW - 0.4), barH * 2);
      }
    };

    // Original waveform layer (amber/slate ghost)
    if (originalPeaks) {
      drawPeaks(
        originalPeaks,
        listenMode === 'original'
          ? 'rgba(251, 191, 36, 0.82)'
          : 'rgba(251, 191, 36, 0.25)'
      );
    }

    // Cleaned waveform layer (vivid violet/emerald)
    if (result?.cleanedPeaks) {
      drawPeaks(
        result.cleanedPeaks,
        listenMode === 'cleaned'
          ? 'rgba(139, 126, 248, 0.92)'
          : 'rgba(139, 126, 248, 0.28)'
      );
    }

    // Playhead line
    if (durationSec > 0) {
      const px = Math.min(w - 1, Math.max(0, (playheadSec / durationSec) * w));
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
    }

    ctx.restore();
  }, [
    originalPeaks,
    result,
    listenMode,
    playheadSec,
    durationSec,
    visibleNoiseRegion,
  ]);

  // ── Waveform Pointer Events (Seek vs Drag Noise Print) ───────────
  const clientXToSec = useCallback(
    (clientX: number): number => {
      const canvas = canvasRef.current;
      if (!canvas || durationSec <= 0) return 0;
      const rect = canvas.getBoundingClientRect();
      const ratio = Math.max(
        0,
        Math.min(1, (clientX - rect.left) / Math.max(rect.width, 1))
      );
      return ratio * durationSec;
    },
    [durationSec]
  );

  const handleWaveformPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!sourceBuffer) return;
      const sec = clientXToSec(e.clientX);
      if (selectingNoisePrint) {
        dragStartSecRef.current = sec;
        setDragRegion({ startSec: sec, endSec: sec });
        e.currentTarget.setPointerCapture(e.pointerId);
      } else {
        playOffsetSecRef.current = sec;
        setPlayheadSec(sec);
        if (isPlayingRef.current) {
          startPlayback(listenMode, sec);
        }
      }
    },
    [clientXToSec, listenMode, selectingNoisePrint, sourceBuffer, startPlayback]
  );

  const handleWaveformPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!selectingNoisePrint || dragStartSecRef.current === null) return;
      const curr = clientXToSec(e.clientX);
      const startSec = Math.min(dragStartSecRef.current, curr);
      const endSec = Math.max(dragStartSecRef.current, curr);
      setDragRegion({ startSec, endSec });
    },
    [clientXToSec, selectingNoisePrint]
  );

  const handleWaveformPointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!selectingNoisePrint || dragStartSecRef.current === null) return;
      const curr = clientXToSec(e.clientX);
      const startSec = Math.min(dragStartSecRef.current, curr);
      const endSec = Math.max(dragStartSecRef.current, curr);
      dragStartSecRef.current = null;
      setDragRegion(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      if (endSec - startSec >= 0.1) {
        const next: NoiseReducerSettings = {
          ...settings,
          noisePrintRegion: { startSec, endSec },
        };
        setSettings(next);
        setSelectingNoisePrint(false);
        setHasUnprocessedChanges(true);
        if (sourceBuffer && !isProcessing) {
          void runNoiseReduction(sourceBuffer, next);
        }
      }
    },
    [
      clientXToSec,
      isProcessing,
      runNoiseReduction,
      selectingNoisePrint,
      settings,
      sourceBuffer,
    ]
  );

  // ── Export & Apply Handlers ──────────────────────────────────────
  const handleDownloadWav = useCallback(() => {
    if (!result?.cleanedBuffer) return;
    const blob = encodeAudioBufferToWav(result.cleanedBuffer, {
      bitDepth,
      forceMono: exportMono,
    });
    const url = URL.createObjectURL(blob);
    const cleanBase =
      (sourceName || projectTitle || 'voice-clip').replace(/\.[^.]+$/, '') ||
      'voice-clip';
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cleanBase}-clean-${bitDepth}bit.wav`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [bitDepth, exportMono, projectTitle, result, sourceName]);

  const handleApplyToVideo = useCallback(() => {
    if (!result?.cleanedBuffer) return;
    const wavBlob = encodeAudioBufferToWav(result.cleanedBuffer, {
      bitDepth: 16,
      forceMono: false,
    });
    onApplyCleanedAudioToProject({
      buffer: result.cleanedBuffer,
      wavBlob,
      settings,
    });
    setAppliedBanner(true);
  }, [onApplyCleanedAudioToProject, result, settings]);

  const activePresetDesc = useMemo(
    () =>
      NOISE_REDUCER_PRESETS.find((p) => p.id === activePresetId)?.description ??
      '',
    [activePresetId]
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#2a2a3e] bg-[#161622] shadow-2xl">
        {/* Top Header */}
        <div className="flex items-center justify-between border-b border-[#2a2a3e] bg-[#1a1a28] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#6c5ce7]/25 text-[#a79bff]">
              <AudioLines size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Advanced Voice Noise Reducer
              </h2>
              <p className="text-[11px] text-[#9a9ab5]">
                STFT Spectral Denoiser · Rustle/Crinkle Suppressor · De-Reverb ·
                Speech-Core Gate · Studio Polish
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#a0a0b8] hover:bg-[#24243a] hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Audio Source Bar */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDropFile}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[#383858] bg-[#10101a] px-4 py-3"
          >
            <div className="min-w-0 flex-1">
              {sourceBuffer ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-semibold text-white">
                    {sourceName}
                  </span>
                  <span className="rounded bg-[#24243a] px-2 py-0.5 text-[10px] text-[#c7c0ff]">
                    {(sourceBuffer.sampleRate / 1000).toFixed(1)} kHz ·{' '}
                    {sourceBuffer.numberOfChannels > 1 ? 'Stereo' : 'Mono'} ·{' '}
                    {formatAudioTime(sourceBuffer.duration)}
                  </span>
                  {result?.analysis.usedManualNoisePrint && (
                    <span className="rounded bg-sky-500/20 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                      Custom Noise Print
                    </span>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#a0a0b8]">
                  Drop any voice/audio clip (WAV, MP3, M4A, OGG, FLAC, MP4) here
                  or load your project video&apos;s audio track.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {projectVideoFile && (
                <button
                  type="button"
                  disabled={isLoadingFile || isProcessing}
                  onClick={() =>
                    void loadMediaSource(
                      projectVideoFile,
                      `${projectTitle || projectVideoFile.name} (Video Audio)`
                    )
                  }
                  className="flex items-center gap-1.5 rounded-lg border border-[#6c5ce7]/50 bg-[#6c5ce7]/15 px-3 py-1.5 text-xs font-medium text-[#d6d1ff] hover:bg-[#6c5ce7] hover:text-white disabled:opacity-50"
                >
                  <Film size={13} />
                  Load Video Audio
                </button>
              )}
              <button
                type="button"
                disabled={isLoadingFile || isProcessing}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 rounded-lg bg-[#6c5ce7] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7c6cf7] disabled:opacity-50"
              >
                {isLoadingFile ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Upload size={13} />
                )}
                <span>{sourceBuffer ? 'Change Clip' : 'Upload Voice Clip'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,video/*"
                onChange={handleFileInputChange}
                className="hidden"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              <AlertCircle size={15} className="flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Waveform + Instant A/B Audition + Metrics */}
          {sourceBuffer && (
            <div className="space-y-3 rounded-xl border border-[#2a2a3e] bg-[#11111b] p-3.5">
              {/* Transport & A/B Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={togglePlayPause}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[#6c5ce7] text-white hover:bg-[#7c6cf7] disabled:opacity-50"
                    title={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? <Pause size={15} /> : <Play size={15} />}
                  </button>

                  <span className="font-mono text-xs text-[#d6d1ff]">
                    {formatAudioTime(playheadSec)} /{' '}
                    {formatAudioTime(durationSec)}
                  </span>

                  {/* Instant A/B Listen Toggle */}
                  <div className="ml-2 flex rounded-lg border border-[#2a2a3e] bg-[#0a0a12] p-0.5">
                    <button
                      type="button"
                      onClick={() => switchListenMode('original')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        listenMode === 'original'
                          ? 'bg-amber-500/25 text-amber-300'
                          : 'text-[#8e8ea8] hover:text-white'
                      }`}
                    >
                      A · Original
                    </button>
                    <button
                      type="button"
                      disabled={!result}
                      onClick={() => switchListenMode('cleaned')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-40 ${
                        listenMode === 'cleaned'
                          ? 'bg-[#6c5ce7] text-white'
                          : 'text-[#8e8ea8] hover:text-white'
                      }`}
                    >
                      B · Cleaned
                    </button>
                  </div>
                </div>

                {/* Noise Print Capture Tool */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectingNoisePrint((v) => !v)}
                    title="Drag across a quiet background-noise region on the waveform to capture an exact noise profile"
                    className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      selectingNoisePrint
                        ? 'bg-sky-500 text-white'
                        : 'bg-[#24243a] text-[#b5d9ff] hover:bg-sky-500/30'
                    }`}
                  >
                    <Scissors size={12} />
                    {selectingNoisePrint
                      ? 'Drag Noise Region…'
                      : 'Capture Noise Print'}
                  </button>
                  {settings.noisePrintRegion && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...settings, noisePrintRegion: null };
                        setSettings(next);
                        setHasUnprocessedChanges(true);
                        if (sourceBuffer && !isProcessing) {
                          void runNoiseReduction(sourceBuffer, next);
                        }
                      }}
                      className="rounded-md bg-[#24243a] px-2 py-1 text-[10px] text-[#a0a0b8] hover:text-white"
                    >
                      Auto Print
                    </button>
                  )}
                </div>
              </div>

              {/* Dual-layer Waveform Canvas */}
              <div className="relative overflow-hidden rounded-lg border border-[#24243a]">
                <canvas
                  ref={canvasRef}
                  onPointerDown={handleWaveformPointerDown}
                  onPointerMove={handleWaveformPointerMove}
                  onPointerUp={handleWaveformPointerUp}
                  className={`h-28 w-full touch-none ${
                    selectingNoisePrint ? 'cursor-crosshair' : 'cursor-pointer'
                  }`}
                />
                <div className="pointer-events-none absolute bottom-1.5 left-2 flex items-center gap-3 text-[10px]">
                  <span className="flex items-center gap-1 text-amber-300/80">
                    <span className="h-2 w-2 rounded-full bg-amber-400/70" />
                    Original
                  </span>
                  <span className="flex items-center gap-1 text-[#b5acff]">
                    <span className="h-2 w-2 rounded-full bg-[#8b7ef8]" />
                    Cleaned
                  </span>
                  {settings.noisePrintRegion && (
                    <span className="text-sky-300">
                      Noise Print:{' '}
                      {formatAudioTime(settings.noisePrintRegion.startSec)}–
                      {formatAudioTime(settings.noisePrintRegion.endSec)}
                    </span>
                  )}
                </div>
              </div>

              {/* Processing Progress OR Acoustic Analysis Strip */}
              {isProcessing ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-[#c7c0ff]">
                    <span className="flex items-center gap-1.5">
                      <Loader2 size={13} className="animate-spin" />
                      {processStage}
                    </span>
                    <span className="font-semibold">{processProgress}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#24243a]">
                    <div
                      className="h-full rounded-full bg-[#6c5ce7] transition-all duration-150"
                      style={{ width: `${processProgress}%` }}
                    />
                  </div>
                </div>
              ) : (
                result && (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {/* Metrics */}
                    <div className="grid grid-cols-4 gap-1.5">
                      <div className="rounded-lg bg-[#181826] p-2 text-center">
                        <div className="text-[9px] uppercase text-[#8e8ea8]">
                          Before Floor
                        </div>
                        <div className="mt-0.5 text-xs font-bold text-amber-300">
                          {result.analysis.originalNoiseFloorDb} dB
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#181826] p-2 text-center">
                        <div className="text-[9px] uppercase text-[#8e8ea8]">
                          After Floor
                        </div>
                        <div className="mt-0.5 text-xs font-bold text-emerald-300">
                          {result.analysis.cleanedNoiseFloorDb} dB
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#181826] p-2 text-center">
                        <div className="text-[9px] uppercase text-[#8e8ea8]">
                          Noise Cut
                        </div>
                        <div className="mt-0.5 text-xs font-bold text-[#a79bff]">
                          +{result.analysis.estimatedSnrGainDb} dB
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#181826] p-2 text-center">
                        <div className="text-[9px] uppercase text-[#8e8ea8]">
                          Peak Out
                        </div>
                        <div className="mt-0.5 text-xs font-bold text-white">
                          {result.analysis.peakLevelDb} dB
                        </div>
                      </div>
                    </div>

                    {/* 5-Band Spectral Reduction Meter */}
                    <div className="rounded-lg bg-[#181826] px-3 py-2">
                      <div className="mb-1 flex items-center justify-between text-[9px] uppercase tracking-wider text-[#8e8ea8]">
                        <span>Spectral Attenuation by Band</span>
                        <span>avg dB cut</span>
                      </div>
                      <div className="grid grid-cols-5 gap-2">
                        {result.analysis.bandStats.map((band) => {
                          const pct = Math.min(
                            100,
                            Math.round((band.avgReductionDb / 28) * 100)
                          );
                          return (
                            <div key={band.label} className="space-y-1">
                              <div className="flex items-center justify-between text-[9px]">
                                <span className="truncate text-[#c0c0d8]">
                                  {band.label}
                                </span>
                                <span className="font-mono text-[#a79bff]">
                                  -{band.avgReductionDb}
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0c0c14]">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-[#6c5ce7] to-emerald-400"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )
              )}
            </div>
          )}

          {/* Studio Presets */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#d6d1ff]">
                <Sparkles size={13} className="text-[#8b7ef8]" />
                <span>Noise Reduction Presets</span>
              </div>
              <button
                type="button"
                onClick={resetSettings}
                className="flex items-center gap-1 text-[11px] text-[#a0a0b8] hover:text-white"
              >
                <RotateCcw size={11} /> Reset Defaults
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
              {NOISE_REDUCER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  title={preset.description}
                  className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                    activePresetId === preset.id
                      ? 'border-[#8b7ef8] bg-[#6c5ce7]/25 text-white'
                      : 'border-[#2a2a3e] bg-[#12121d] text-[#a0a0b8] hover:border-[#6c5ce7]/60 hover:text-white'
                  }`}
                >
                  <div className="truncate text-[11px] font-semibold">
                    {preset.name}
                  </div>
                </button>
              ))}
            </div>
            {activePresetDesc && (
              <p className="text-[11px] text-[#8e8ea8]">{activePresetDesc}</p>
            )}
          </div>

          {/* Advanced Settings Tabs */}
          <div className="rounded-xl border border-[#2a2a3e] bg-[#11111b] p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#24243a] pb-3">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setSettingsTab('denoise')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    settingsTab === 'denoise'
                      ? 'bg-[#6c5ce7] text-white'
                      : 'bg-[#1e1e30] text-[#a0a0b8] hover:text-white'
                  }`}
                >
                  <Waves size={13} />
                  Spectral Denoise
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsTab('filters')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    settingsTab === 'filters'
                      ? 'bg-[#6c5ce7] text-white'
                      : 'bg-[#1e1e30] text-[#a0a0b8] hover:text-white'
                  }`}
                >
                  <Sliders size={13} />
                  Filters &amp; Hum
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsTab('polish')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    settingsTab === 'polish'
                      ? 'bg-[#6c5ce7] text-white'
                      : 'bg-[#1e1e30] text-[#a0a0b8] hover:text-white'
                  }`}
                >
                  <Volume2 size={13} />
                  Voice Gate &amp; Polish
                </button>
              </div>

              {sourceBuffer && (
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => void runNoiseReduction(sourceBuffer, settings)}
                  className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all disabled:opacity-50 ${
                    hasUnprocessedChanges
                      ? 'bg-emerald-500 text-[#09150f] shadow-lg shadow-emerald-500/20 hover:bg-emerald-400'
                      : 'bg-[#24243a] text-[#d6d1ff] hover:bg-[#6c5ce7] hover:text-white'
                  }`}
                >
                  {isProcessing ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Sparkles size={13} />
                  )}
                  <span>
                    {hasUnprocessedChanges
                      ? 'Apply Settings & Process'
                      : 'Re-Process Audio'}
                  </span>
                </button>
              )}
            </div>

            {/* Tab 1: Spectral Denoise */}
            {settingsTab === 'denoise' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <SliderControl
                  label="Noise Reduction Strength"
                  valueLabel={`${settings.reductionStrength}%`}
                  hint="Overall spectral subtraction intensity"
                  min={0}
                  max={100}
                  step={1}
                  value={settings.reductionStrength}
                  onChange={(v) => updateSetting('reductionStrength', v)}
                />
                <SliderControl
                  label="Rustle / Crinkle Suppressor"
                  valueLabel={`${settings.transientSuppression}%`}
                  hint="Targets non-stationary fabric, bag & mic handling noise"
                  min={0}
                  max={100}
                  step={1}
                  value={settings.transientSuppression}
                  onChange={(v) => updateSetting('transientSuppression', v)}
                />
                <SliderControl
                  label="Room De-Reverb"
                  valueLabel={`${settings.deReverb}%`}
                  hint="Tightens room echo tails for a close-mic vocal feel"
                  min={0}
                  max={100}
                  step={1}
                  value={settings.deReverb}
                  onChange={(v) => updateSetting('deReverb', v)}
                />
                <SliderControl
                  label="Noise Sensitivity"
                  valueLabel={`${settings.sensitivity.toFixed(2)}×`}
                  hint="Higher catches stubborn background noise"
                  min={50}
                  max={300}
                  step={5}
                  value={Math.round(settings.sensitivity * 100)}
                  onChange={(v) => updateSetting('sensitivity', v / 100)}
                />
                <SliderControl
                  label="Spectral Floor"
                  valueLabel={`${settings.spectralFloorDb} dB`}
                  hint="Keep subtle room air to avoid robotic artifacts"
                  min={-60}
                  max={-6}
                  step={1}
                  value={settings.spectralFloorDb}
                  onChange={(v) => updateSetting('spectralFloorDb', v)}
                />
                <SliderControl
                  label="Frequency Smoothing"
                  valueLabel={`${settings.frequencySmoothing} bins`}
                  hint="Eliminates metallic chirps / musical noise"
                  min={0}
                  max={5}
                  step={1}
                  value={settings.frequencySmoothing}
                  onChange={(v) => updateSetting('frequencySmoothing', v)}
                />
                <SliderControl
                  label="Temporal Smoothing"
                  valueLabel={`${Math.round(settings.temporalSmoothing * 100)}%`}
                  hint="Decision-directed stability across frames"
                  min={50}
                  max={98}
                  step={1}
                  value={Math.round(settings.temporalSmoothing * 100)}
                  onChange={(v) => updateSetting('temporalSmoothing', v / 100)}
                />
                <SliderControl
                  label="Dry / Wet Mix"
                  valueLabel={`${settings.dryWetMix}%`}
                  hint="Blend clean signal with original ambience"
                  min={0}
                  max={100}
                  step={1}
                  value={settings.dryWetMix}
                  onChange={(v) => updateSetting('dryWetMix', v)}
                />
              </div>
            )}

            {/* Tab 2: Filters & Power Hum */}
            {settingsTab === 'filters' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <SliderControl
                  label="High-Pass Rumble Cut"
                  valueLabel={`${settings.highPassHz} Hz`}
                  hint="Removes AC rumble, wind thumps & mic bumps"
                  min={20}
                  max={250}
                  step={5}
                  value={settings.highPassHz}
                  onChange={(v) => updateSetting('highPassHz', v)}
                />
                <SliderControl
                  label="Low-Pass Hiss Ceiling"
                  valueLabel={`${(settings.lowPassHz / 1000).toFixed(1)} kHz`}
                  hint="Tames ultra-high preamp hiss above vocal clarity"
                  min={6000}
                  max={20000}
                  step={500}
                  value={settings.lowPassHz}
                  onChange={(v) => updateSetting('lowPassHz', v)}
                />

                {/* Mains Power Hum Selector */}
                <div className="space-y-1.5 rounded-lg border border-[#24243a] bg-[#161624] p-3">
                  <div className="flex items-center justify-between text-xs font-medium text-[#d6d1ff]">
                    <span>Powerline Hum Notch</span>
                    <span className="text-[10px] text-[#8e8ea8]">
                      + 2nd/3rd/4th harmonics
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { value: 'off', label: 'Off' },
                        { value: 50, label: '50 Hz (SL/EU)' },
                        { value: 60, label: '60 Hz (US)' },
                      ] as Array<{ value: HumFrequencyMode; label: string }>
                    ).map((opt) => (
                      <button
                        key={String(opt.value)}
                        type="button"
                        onClick={() => updateSetting('humFrequency', opt.value)}
                        className={`rounded-md py-1.5 text-[11px] font-medium transition-colors ${
                          settings.humFrequency === opt.value
                            ? 'bg-[#6c5ce7] text-white'
                            : 'bg-[#24243a] text-[#a0a0b8] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <SliderControl
                  label="Hum Notch Depth"
                  valueLabel={`${settings.humNotchStrength}%`}
                  hint="Attenuation depth on powerline buzz harmonics"
                  min={0}
                  max={100}
                  step={5}
                  disabled={settings.humFrequency === 'off'}
                  value={settings.humNotchStrength}
                  onChange={(v) => updateSetting('humNotchStrength', v)}
                />
              </div>
            )}

            {/* Tab 3: Voice Gate & Studio Polish */}
            {settingsTab === 'polish' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {/* Adaptive Gate Toggle */}
                <div className="flex flex-col justify-between rounded-lg border border-[#24243a] bg-[#161624] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-white">
                      Adaptive Noise Gate
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.gateEnabled}
                      onClick={() =>
                        updateSetting('gateEnabled', !settings.gateEnabled)
                      }
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                        settings.gateEnabled ? 'bg-[#6c5ce7]' : 'bg-[#2a2a3e]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                          settings.gateEnabled
                            ? 'translate-x-4'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                  <p className="mt-1 text-[10px] text-[#8e8ea8]">
                    Smoothly quiets pauses between spoken sentences without
                    clipping word tails.
                  </p>
                </div>

                <SliderControl
                  label="Gate Threshold"
                  valueLabel={`${settings.gateThresholdDb} dB`}
                  hint="Levels below this get gently attenuated"
                  min={-65}
                  max={-20}
                  step={1}
                  disabled={!settings.gateEnabled}
                  value={settings.gateThresholdDb}
                  onChange={(v) => updateSetting('gateThresholdDb', v)}
                />
                <SliderControl
                  label="Gate Reduction"
                  valueLabel={`-${settings.gateReductionDb} dB`}
                  hint="How much silence pauses are lowered"
                  min={0}
                  max={48}
                  step={1}
                  disabled={!settings.gateEnabled}
                  value={settings.gateReductionDb}
                  onChange={(v) => updateSetting('gateReductionDb', v)}
                />
                <SliderControl
                  label="Voice Clarity EQ"
                  valueLabel={`${settings.voiceClarity}%`}
                  hint="Cuts 260Hz boxiness & lifts 3.2kHz speech presence"
                  min={0}
                  max={100}
                  step={1}
                  value={settings.voiceClarity}
                  onChange={(v) => updateSetting('voiceClarity', v)}
                />
                <SliderControl
                  label="Sibilance De-Esser"
                  valueLabel={`${settings.deEsser}%`}
                  hint="Softens harsh S / ස / ශ sharpness around 6 kHz"
                  min={0}
                  max={100}
                  step={1}
                  value={settings.deEsser}
                  onChange={(v) => updateSetting('deEsser', v)}
                />
                <SliderControl
                  label="Output Makeup Gain"
                  valueLabel={`${settings.outputGainDb > 0 ? '+' : ''}${settings.outputGainDb} dB`}
                  hint="Fine-tune final voice volume"
                  min={-12}
                  max={12}
                  step={1}
                  value={settings.outputGainDb}
                  onChange={(v) => updateSetting('outputGainDb', v)}
                />

                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#24243a] bg-[#161624] px-3 py-2.5 sm:col-span-2 lg:col-span-3">
                  <div>
                    <div className="text-xs font-medium text-white">
                      Auto-Level Loudness &amp; Soft Peak Limiter
                    </div>
                    <div className="text-[10px] text-[#8e8ea8]">
                      Balances spoken volume to broadcast loudness (-15.5 dBFS
                      RMS) with a transparent -1 dBTP limiter.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.normalizeLoudness}
                    onChange={(e) =>
                      updateSetting('normalizeLoudness', e.target.checked)
                    }
                    className="h-4 w-4 accent-[#6c5ce7]"
                  />
                </label>
              </div>
            )}
          </div>

          {appliedBanner && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
              <CheckCircle2 size={15} />
              <span>
                Cleaned audio applied to your video project! Both the live
                preview and MP4 export will now use this denoised voice track.
              </span>
            </div>
          )}
        </div>

        {/* Footer Export & Apply Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2a2a3e] bg-[#1a1a28] px-5 py-3">
          {/* WAV Output Options */}
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#a0a0b8]">
            <div className="flex items-center gap-1 rounded-md border border-[#2a2a3e] bg-[#10101a] p-0.5">
              {([16, 24] as WavBitDepth[]).map((bits) => (
                <button
                  key={bits}
                  type="button"
                  onClick={() => setBitDepth(bits)}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    bitDepth === bits
                      ? 'bg-[#6c5ce7] text-white'
                      : 'text-[#a0a0b8] hover:text-white'
                  }`}
                >
                  {bits}-bit WAV
                </button>
              ))}
            </div>
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
              <input
                type="checkbox"
                checked={exportMono}
                onChange={(e) => setExportMono(e.target.checked)}
                className="accent-[#6c5ce7]"
              />
              <span>Mono Voice</span>
            </label>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {hasAppliedCleanVideoAudio && (
              <button
                type="button"
                onClick={() => {
                  onClearProjectCleanedAudio();
                  setAppliedBanner(false);
                }}
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
              >
                Restore Original Video Audio
              </button>
            )}

            {projectVideoFile && result && (
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleApplyToVideo}
                className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                <Film size={14} />
                Apply to Video Project
              </button>
            )}

            <button
              type="button"
              disabled={!result || isProcessing}
              onClick={handleDownloadWav}
              className="flex items-center gap-1.5 rounded-lg bg-[#6c5ce7] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7c6cf7] disabled:opacity-40"
            >
              <Download size={14} />
              Download Clean WAV
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface SliderControlProps {
  label: string;
  valueLabel: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}

const SliderControl: React.FC<SliderControlProps> = ({
  label,
  valueLabel,
  hint,
  min,
  max,
  step,
  value,
  disabled = false,
  onChange,
}) => (
  <div
    className={`space-y-1 rounded-lg border border-[#24243a] bg-[#161624] p-3 ${
      disabled ? 'opacity-45' : ''
    }`}
  >
    <div className="flex items-center justify-between text-xs">
      <span className="font-medium text-white">{label}</span>
      <span className="font-mono text-[11px] font-semibold text-[#b5acff]">
        {valueLabel}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="w-full accent-[#6c5ce7]"
    />
    <p className="text-[10px] leading-snug text-[#8e8ea8]">{hint}</p>
  </div>
);

export default NoiseReducerModal;
