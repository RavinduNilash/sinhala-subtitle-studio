'use client';

import React, { useCallback, useEffect, useMemo } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import {
  Upload,
  Grid3X3,
  MonitorPlay,
  Loader2,
  AudioLines,
  Scissors,
} from 'lucide-react';
import {
  ASPECT_DIMENSIONS,
  DEFAULT_BOTTOM_FADE,
  type AspectRatioMode,
  type BottomFadeConfig,
  type VideoProject,
} from '@/types/caption';
import SinhalaCaptionComposition from '@/components/remotion/SinhalaCaptionComposition';
import BottomFadeTimelineBar from './BottomFadeTimelineBar';

interface PreviewStagePaneProps {
  project: VideoProject;
  playerRef: React.RefObject<PlayerRef | null>;
  currentSec: number;
  onCurrentSecChange: (sec: number) => void;
  onSeekToSec: (sec: number) => void;
  cleanedAudioUrl?: string;
  showSafeZones: boolean;
  showFadeTrimPanel: boolean;
  shortcutToast: string | null;
  isTranscribing: boolean;
  transcribeStatus: string | null;
  onToggleSafeZones: () => void;
  onToggleFadeTrimPanel: () => void;
  onOpenNoiseReducer: () => void;
  onUploadVideo: (file: File) => void;
  onChangeAspect: (aspect: AspectRatioMode) => void;
  onUpdateBottomFade: (updates: Partial<BottomFadeConfig>) => void;
}

const ASPECT_OPTIONS: AspectRatioMode[] = ['9:16', '4:5', '16:9'];

const PreviewStagePane: React.FC<PreviewStagePaneProps> = ({
  project,
  playerRef,
  currentSec,
  onCurrentSecChange,
  onSeekToSec,
  cleanedAudioUrl,
  showSafeZones,
  showFadeTrimPanel,
  shortcutToast,
  isTranscribing,
  transcribeStatus,
  onToggleSafeZones,
  onToggleFadeTrimPanel,
  onOpenNoiseReducer,
  onUploadVideo,
  onChangeAspect,
  onUpdateBottomFade,
}) => {
  const dims = ASPECT_DIMENSIONS[project.aspectRatio];
  const bottomFade = project.bottomFade ?? DEFAULT_BOTTOM_FADE;
  const isTrimPanelVisible = bottomFade.enabled && showFadeTrimPanel;

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const handleFrameUpdate = (e: { detail: { frame: number } }) => {
      onCurrentSecChange(e.detail.frame / Math.max(1, project.fps));
    };
    player.addEventListener('frameupdate', handleFrameUpdate);
    return () => {
      player.removeEventListener('frameupdate', handleFrameUpdate);
    };
  }, [
    playerRef,
    onCurrentSecChange,
    project.fps,
    project.videoUrl,
    project.aspectRatio,
  ]);

  const handleFileSelect = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) onUploadVideo(file);
    };
    input.click();
  }, [onUploadVideo]);

  // Calculate display scale to fit in the preview area (leave room only when trim bar is shown)
  const maxPreviewWidth = 480;
  const maxPreviewHeight = isTrimPanelVisible ? 530 : 680;
  const scale = Math.min(
    maxPreviewWidth / dims.width,
    maxPreviewHeight / dims.height
  );
  const displayWidth = Math.round(dims.width * scale);
  const displayHeight = Math.round(dims.height * scale);

  const durationInFrames = useMemo(
    () => Math.max(Math.round(project.durationSec * project.fps), 1),
    [project.durationSec, project.fps]
  );

  const inputProps = useMemo(
    () => ({
      videoUrl: project.videoUrl,
      cleanedAudioUrl,
      lines: project.lines,
      showSafeZones,
      bottomFade: project.bottomFade,
    }),
    [
      project.videoUrl,
      cleanedAudioUrl,
      project.lines,
      showSafeZones,
      project.bottomFade,
    ]
  );

  return (
    <div className="flex h-full flex-col bg-[#0f0f14]">
      {/* Toolbar */}
      <div className="flex items-center justify-between border-b border-[#2a2a3e] px-4 py-2">
        <div className="flex items-center gap-2">
          <MonitorPlay size={16} className="text-[#6c5ce7]" />
          <span className="text-sm font-medium text-[#a0a0b8]">Preview</span>
          {isTranscribing && (
            <span className="ml-2 inline-flex items-center gap-1.5 rounded-full bg-[#6c5ce7]/20 px-2.5 py-0.5 text-xs text-[#c7c0ff]">
              <Loader2 size={12} className="animate-spin" />
              {transcribeStatus || 'Auto-transcribing…'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {/* Aspect ratio switcher */}
          <div className="flex rounded-lg border border-[#2a2a3e] bg-[#1a1a24]">
            {ASPECT_OPTIONS.map((aspect) => (
              <button
                key={aspect}
                onClick={() => onChangeAspect(aspect)}
                className={`px-2.5 py-1 text-xs font-medium transition-colors ${
                  project.aspectRatio === aspect
                    ? 'bg-[#6c5ce7] text-white'
                    : 'text-[#a0a0b8] hover:text-white'
                } ${aspect === '9:16' ? 'rounded-l-md' : ''} ${aspect === '16:9' ? 'rounded-r-md' : ''}`}
              >
                {aspect}
              </button>
            ))}
          </div>

          {/* Show / Hide Bottom Fade Trim panel switch (visible when Bottom Color Fade is ON) */}
          {bottomFade.enabled && (
            <button
              type="button"
              role="switch"
              aria-checked={showFadeTrimPanel}
              onClick={onToggleFadeTrimPanel}
              title="Show or hide Bottom Fade Trim timeline (Shortcut: T)"
              className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                showFadeTrimPanel
                  ? 'border-[#6c5ce7]/60 bg-[#6c5ce7]/20 text-[#d6d1ff]'
                  : 'border-[#2a2a3e] bg-[#1a1a24] text-[#a0a0b8] hover:text-white'
              }`}
            >
              <Scissors size={12} />
              <span>Fade Trim</span>
              <span
                className={`relative inline-flex h-3.5 w-6 items-center rounded-full transition-colors ${
                  showFadeTrimPanel ? 'bg-[#6c5ce7]' : 'bg-[#2a2a3e]'
                }`}
              >
                <span
                  className={`inline-block h-2.5 w-2.5 transform rounded-full bg-white transition-transform ${
                    showFadeTrimPanel ? 'translate-x-3' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          )}

          {/* Safe zones toggle */}
          <button
            onClick={onToggleSafeZones}
            title="Toggle safe zones"
            className={`rounded-md p-1.5 ${
              showSafeZones
                ? 'bg-[#6c5ce7] text-white'
                : 'text-[#a0a0b8] hover:bg-[#24243a]'
            }`}
          >
            <Grid3X3 size={16} />
          </button>

          {/* Advanced Voice Noise Reducer trigger */}
          <button
            type="button"
            onClick={onOpenNoiseReducer}
            title="Open Advanced Voice Noise Reducer"
            className={`relative flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              cleanedAudioUrl
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-[#2a2a3e] bg-[#1a1a24] text-[#c7c0ff] hover:border-[#6c5ce7] hover:bg-[#24243a] hover:text-white'
            }`}
          >
            <AudioLines size={14} />
            <span>{cleanedAudioUrl ? 'Denoised' : 'Denoise'}</span>
            {cleanedAudioUrl && (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            )}
          </button>

          {/* Upload video button */}
          <button
            onClick={handleFileSelect}
            disabled={isTranscribing}
            title="Upload video (you can choose AI Generate, SRT Upload, or JSON Upload for captions)"
            className="flex items-center gap-1.5 rounded-md bg-[#6c5ce7] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#7c6cf7] disabled:opacity-50"
          >
            <Upload size={14} />
            <span>Upload Video</span>
          </button>
        </div>
      </div>

      {/* Player area */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4">
        <div
          className="overflow-hidden rounded-lg shadow-2xl"
          style={{ width: displayWidth, height: displayHeight }}
        >
          <Player
            ref={playerRef}
            component={SinhalaCaptionComposition}
            inputProps={inputProps}
            durationInFrames={durationInFrames}
            compositionWidth={dims.width}
            compositionHeight={dims.height}
            fps={project.fps}
            style={{ width: displayWidth, height: displayHeight }}
            controls
            loop
            autoPlay={false}
          />
        </div>

        {/* Non-intrusive shortcut HUD toast */}
        {shortcutToast && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-full border border-[#6c5ce7]/50 bg-[#141422]/90 px-3 py-1 text-xs font-medium text-[#e8e4ff] shadow-lg backdrop-blur-sm">
            {shortcutToast}
          </div>
        )}
      </div>

      {/* Visual Bottom Color Fade Trimmer directly beneath the video preview */}
      {isTrimPanelVisible && (
        <BottomFadeTimelineBar
          bottomFade={bottomFade}
          durationSec={project.durationSec}
          currentSec={currentSec}
          lines={project.lines}
          onSeekToSec={onSeekToSec}
          onUpdateBottomFade={onUpdateBottomFade}
        />
      )}

      {/* Footer info */}
      <div className="border-t border-[#2a2a3e] px-4 py-1.5 text-center text-xs text-[#4a4a6a]">
        {dims.width}×{dims.height} · {project.fps}fps ·{' '}
        {project.durationSec.toFixed(1)}s · {project.lines.length} lines
      </div>
    </div>
  );
};

export default PreviewStagePane;
