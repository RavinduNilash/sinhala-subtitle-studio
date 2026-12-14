'use client';

import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  X,
  Download,
  FileText,
  FileJson,
  Film,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Gauge,
} from 'lucide-react';
import { ASPECT_DIMENSIONS, type VideoProject } from '@/types/caption';
import { linesToSrt } from '@/lib/srtUtils';
import { demuxMp4VideoTrack } from '@/lib/mp4Demuxer';
import {
  computeExportBitrate,
  exportProjectToMp4,
  getExportResolutionScale,
  type ExportBitratePreset,
  type ExportFps,
  type ExportQuality,
  type Mp4ExportProgress,
} from '@/lib/mp4Exporter';

interface ExportModalProps {
  project: VideoProject;
  uploadedFile: File | null;
  cleanedAudioBuffer?: AudioBuffer | null;
  isOpen: boolean;
  onClose: () => void;
}

const FPS_OPTIONS: Array<{ value: ExportFps; label: string; tag: string }> = [
  { value: 24, label: '24 fps', tag: 'Cinema' },
  { value: 25, label: '25 fps', tag: 'PAL' },
  { value: 30, label: '30 fps', tag: 'Standard' },
  { value: 50, label: '50 fps', tag: 'Smooth' },
  { value: 60, label: '60 fps', tag: 'Ultra' },
];

const BITRATE_OPTIONS: Array<{
  value: ExportBitratePreset;
  label: string;
  desc: string;
}> = [
  { value: 'balanced', label: 'Balanced', desc: 'Smaller file' },
  { value: 'high', label: 'High', desc: 'Recommended' },
  { value: 'ultra', label: 'Ultra', desc: 'Max sharpness' },
];

const ExportModal: React.FC<ExportModalProps> = ({
  project,
  uploadedFile,
  cleanedAudioBuffer,
  isOpen,
  onClose,
}) => {
  const [quality, setQuality] = useState<ExportQuality>('1080p');
  const [fps, setFps] = useState<ExportFps>(
    ([24, 25, 30, 50, 60].includes(project.fps) ? project.fps : 30) as ExportFps
  );
  const [bitratePreset, setBitratePreset] =
    useState<ExportBitratePreset>('high');
  const [isRendering, setIsRendering] = useState(false);
  const [progress, setProgress] = useState<Mp4ExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [sourceInfo, setSourceInfo] = useState<{
    width: number;
    height: number;
    fps: number;
    codec: string;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Auto-detect source MP4/MOV resolution & FPS and pre-select the nearest matching FPS
  useEffect(() => {
    if (!isOpen || !uploadedFile) {
      setSourceInfo(null);
      return;
    }
    let cancelled = false;
    void demuxMp4VideoTrack(uploadedFile)
      .then((track) => {
        if (cancelled || !track) return;
        setSourceInfo({
          width: track.displayWidth,
          height: track.displayHeight,
          fps: track.estimatedFps,
          codec: track.codec,
        });
        const allowed: ExportFps[] = [24, 25, 30, 50, 60];
        const nearest = allowed.reduce((best, cand) =>
          Math.abs(cand - track.estimatedFps) < Math.abs(best - track.estimatedFps)
            ? cand
            : best
        );
        setFps(nearest);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isOpen, uploadedFile]);

  const dims = ASPECT_DIMENSIONS[project.aspectRatio];
  const scaleFactor = getExportResolutionScale(quality);
  const outWidth = Math.round((dims.width * scaleFactor) / 2) * 2;
  const outHeight = Math.round((dims.height * scaleFactor) / 2) * 2;
  const targetBitrateMbps = (
    computeExportBitrate(outWidth, outHeight, fps, bitratePreset) / 1_000_000
  ).toFixed(1);

  const downloadBlob = useCallback((blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const handleMp4Export = useCallback(async () => {
    const controller = new AbortController();
    abortRef.current = controller;

    setIsRendering(true);
    setExportError(null);
    setExportSuccess(false);
    setProgress({ percent: 0, stage: 'Starting MP4 export…' });

    try {
      const mp4Blob = await exportProjectToMp4({
        project,
        uploadedFile,
        overrideAudioBuffer: cleanedAudioBuffer ?? null,
        quality,
        fps,
        bitratePreset,
        signal: controller.signal,
        onProgress: setProgress,
      });

      const safeTitle =
        (project.title || 'sinhala-subtitled-video')
          .replace(/[^a-zA-Z0-9\u0D80-\u0DFF _-]+/g, '')
          .trim() || 'sinhala-subtitled-video';
      downloadBlob(mp4Blob, `${safeTitle}_${quality}_${fps}fps.mp4`);
      setExportSuccess(true);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExportError('MP4 export cancelled.');
      } else {
        setExportError(
          err instanceof Error ? err.message : 'Failed to export MP4 video.'
        );
      }
    } finally {
      setIsRendering(false);
      abortRef.current = null;
    }
  }, [
    project,
    uploadedFile,
    cleanedAudioBuffer,
    quality,
    fps,
    bitratePreset,
    downloadBlob,
  ]);

  const handleCancelRender = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleClose = useCallback(() => {
    if (isRendering) {
      abortRef.current?.abort();
    }
    onClose();
  }, [isRendering, onClose]);

  if (!isOpen) return null;

  const handleSrtExport = () => {
    const srt = linesToSrt(project.lines);
    downloadBlob(
      new Blob([srt], { type: 'text/plain;charset=utf-8' }),
      `${project.title || 'subtitles'}.srt`
    );
  };

  const handleJsonExport = () => {
    const json = JSON.stringify(project, null, 2);
    downloadBlob(
      new Blob([json], { type: 'application/json' }),
      `${project.title || 'project'}.json`
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#2a2a3e] bg-[#1a1a24] p-6 shadow-2xl">
        {/* Header */}
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-xl font-bold text-white">Export Video & Files</h2>
          <button
            onClick={handleClose}
            className="rounded-lg p-1.5 text-[#a0a0b8] hover:bg-[#24243a] hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        {/* Direct MP4 Video Export */}
        <div className="mb-5 rounded-xl border border-[#6c5ce7]/40 bg-[#0f0f14] p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Film size={18} className="text-[#6c5ce7]" />
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Export MP4 Video (Burned-In Subtitles)
                </h3>
                <p className="text-xs text-[#a0a0b8]">
                  {outWidth}×{outHeight} · {fps}fps · ~{targetBitrateMbps} Mbps ·{' '}
                  {project.durationSec.toFixed(1)}s ·{' '}
                  {cleanedAudioBuffer ? (
                    <span className="font-medium text-emerald-300">
                      Denoised Audio
                    </span>
                  ) : (
                    '192k Audio'
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* Resolution selector */}
          <div className="mb-3">
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[#a0a0b8]">
              Resolution
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={isRendering}
                onClick={() => setQuality('2160p')}
                className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                  quality === '2160p'
                    ? 'border-[#6c5ce7] bg-[#6c5ce7]/20 text-white'
                    : 'border-[#2a2a3e] bg-[#1a1a24] text-[#a0a0b8] hover:text-white'
                }`}
              >
                <div className="font-semibold">4K Ultra</div>
                <div className="text-[10px] opacity-75">
                  {dims.width * 2}×{dims.height * 2}
                </div>
              </button>
              <button
                type="button"
                disabled={isRendering}
                onClick={() => setQuality('1080p')}
                className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                  quality === '1080p'
                    ? 'border-[#6c5ce7] bg-[#6c5ce7]/20 text-white'
                    : 'border-[#2a2a3e] bg-[#1a1a24] text-[#a0a0b8] hover:text-white'
                }`}
              >
                <div className="font-semibold">1080p HD</div>
                <div className="text-[10px] opacity-75">
                  {dims.width}×{dims.height}
                </div>
              </button>
              <button
                type="button"
                disabled={isRendering}
                onClick={() => setQuality('720p')}
                className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                  quality === '720p'
                    ? 'border-[#6c5ce7] bg-[#6c5ce7]/20 text-white'
                    : 'border-[#2a2a3e] bg-[#1a1a24] text-[#a0a0b8] hover:text-white'
                }`}
              >
                <div className="font-semibold">720p Fast</div>
                <div className="text-[10px] opacity-75">
                  {Math.round((dims.width * 2) / 3 / 2) * 2}×
                  {Math.round((dims.height * 2) / 3 / 2) * 2}
                </div>
              </button>
            </div>
          </div>

          {/* Frame Rate selector */}
          <div className="mb-3">
            <label className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#a0a0b8]">
              <span className="flex items-center gap-1">
                <Gauge size={12} className="text-[#8b7ef8]" /> Frame Rate (FPS)
              </span>
              <span className="font-normal normal-case text-[#c7c0ff]">
                {sourceInfo
                  ? `Source: ${sourceInfo.width}×${sourceInfo.height} · ${sourceInfo.fps.toFixed(1)}fps`
                  : 'Match source video FPS for smoothest motion'}
              </span>
            </label>
            <div className="grid grid-cols-5 gap-1.5">
              {FPS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isRendering}
                  onClick={() => setFps(opt.value)}
                  className={`rounded-lg border px-1.5 py-1.5 text-center transition-colors ${
                    fps === opt.value
                      ? 'border-[#6c5ce7] bg-[#6c5ce7]/25 text-white'
                      : 'border-[#2a2a3e] bg-[#1a1a24] text-[#a0a0b8] hover:text-white'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.value}</div>
                  <div className="text-[9px] opacity-75">{opt.tag}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Bitrate / Sharpness selector */}
          <div className="mb-4">
            <label className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#a0a0b8]">
              <span>Encoding Quality (VBR)</span>
              <span className="font-mono text-[10px] text-[#c7c0ff]">
                ~{targetBitrateMbps} Mbps
              </span>
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {BITRATE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isRendering}
                  onClick={() => setBitratePreset(opt.value)}
                  className={`rounded-lg border px-2 py-1.5 text-center transition-colors ${
                    bitratePreset === opt.value
                      ? 'border-[#6c5ce7] bg-[#6c5ce7]/25 text-white'
                      : 'border-[#2a2a3e] bg-[#1a1a24] text-[#a0a0b8] hover:text-white'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="text-[9px] opacity-75">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Progress bar */}
          {isRendering && progress && (
            <div className="mb-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[#c7c0ff]">
                <span className="flex items-center gap-1.5">
                  <Loader2 size={13} className="animate-spin" />
                  {progress.stage}
                </span>
                <span className="font-semibold">{progress.percent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#24243a]">
                <div
                  className="h-full rounded-full bg-[#6c5ce7] transition-all duration-150"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
            </div>
          )}

          {/* Success / Error messages */}
          {!isRendering && exportSuccess && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
              <CheckCircle2 size={15} />
              <span>MP4 rendered and downloaded!</span>
            </div>
          )}
          {!isRendering && exportError && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              <AlertCircle size={15} />
              <span>{exportError}</span>
            </div>
          )}

          {/* Render / Cancel button */}
          {isRendering ? (
            <button
              onClick={handleCancelRender}
              className="w-full rounded-lg border border-red-500/40 bg-red-500/15 px-4 py-2.5 text-sm font-medium text-red-200 hover:bg-red-500/25"
            >
              Cancel Export
            </button>
          ) : (
            <button
              onClick={handleMp4Export}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#6c5ce7] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#7c6cf7]"
            >
              <Download size={16} />
              Render &amp; Download MP4 ({quality} · {fps}fps)
            </button>
          )}
        </div>

        {/* Caption & Project Downloads */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#a0a0b8]">
            Caption &amp; Project Files
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              onClick={handleSrtExport}
              className="flex items-center gap-2.5 rounded-lg border border-[#2a2a3e] bg-[#24243a] px-3 py-2.5 text-left hover:border-[#6c5ce7] hover:bg-[#2a2a4a]"
            >
              <FileText size={18} className="text-[#6c5ce7]" />
              <div>
                <div className="text-xs font-medium text-white">SRT File</div>
                <div className="text-[11px] text-[#a0a0b8]">Subtitles</div>
              </div>
              <Download size={14} className="ml-auto text-[#a0a0b8]" />
            </button>

            <button
              onClick={handleJsonExport}
              className="flex items-center gap-2.5 rounded-lg border border-[#2a2a3e] bg-[#24243a] px-3 py-2.5 text-left hover:border-[#6c5ce7] hover:bg-[#2a2a4a]"
            >
              <FileJson size={18} className="text-[#00cec9]" />
              <div>
                <div className="text-xs font-medium text-white">JSON File</div>
                <div className="text-[11px] text-[#a0a0b8]">Project data</div>
              </div>
              <Download size={14} className="ml-auto text-[#a0a0b8]" />
            </button>
          </div>
        </div>

        {/* Close button */}
        <button
          onClick={handleClose}
          className="mt-5 w-full rounded-lg border border-[#2a2a3e] bg-[#24243a] px-4 py-2 text-sm font-medium text-[#e8e8f0] hover:bg-[#2d2d46]"
        >
          Close
        </button>
      </div>
    </div>
  );
};

export default ExportModal;
