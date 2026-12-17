'use client';

import React from 'react';
import {
  AbsoluteFill,
  Audio,
  OffthreadVideo,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { CaptionLine } from '@/types/caption';
import PopWordPreset from './presets/PopWordPreset';
import KaraokeHighlightPreset from './presets/KaraokeHighlightPreset';
import TypewriterLinePreset from './presets/TypewriterLinePreset';
import GlowCaptionPreset from './presets/GlowCaptionPreset';
import BoxPillPreset from './presets/BoxPillPreset';
import BounceWordPreset from './presets/BounceWordPreset';
import SlideUpPreset from './presets/SlideUpPreset';
import WaveCaptionPreset from './presets/WaveCaptionPreset';
import NeonSplitPreset from './presets/NeonSplitPreset';
import HandwrittenPreset from './presets/HandwrittenPreset';
import MonoBoxPreset from './presets/MonoBoxPreset';
import EditorialSerifPreset from './presets/EditorialSerifPreset';
import StyledCaptionPreset from './presets/StyledCaptionPreset';
import BilingualAnimationPreset from './presets/BilingualAnimationPreset';
import DepthForegroundLayer from './DepthForegroundLayer';
import { resolveEffectivePreset } from '@/lib/captionStyleEngine';

export interface SinhalaCaptionCompositionProps {
  videoUrl: string;
  cleanedAudioUrl?: string;
  lines: CaptionLine[];
  showSafeZones: boolean;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(0, 0, 0, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const PresetRenderer: React.FC<{
  line: CaptionLine;
}> = ({ line }) => {
  if (line.bilingualAnimation) {
    return <BilingualAnimationPreset line={line} />;
  }

  const effectivePreset = resolveEffectivePreset(line);
  if (effectivePreset) {
    return <StyledCaptionPreset line={line} preset={effectivePreset} />;
  }

  const presetProps = {
    words: line.words,
    fontFamily: line.fontFamily,
    fontSize: line.fontSize,
    textColor: line.textColor,
    highlightColor: line.highlightColor,
    strokeColor: line.strokeColor,
    strokeWidth: line.strokeWidth ?? 2,
    shadowEnabled: line.shadowEnabled ?? true,
    textAlign: line.textAlign ?? 'center',
    wordLayout: line.wordLayout ?? 'horizontal',
    sinhalaGuard: line.sinhalaGuard ?? true,
    wordSpacing: line.wordSpacing ?? 0.35,
    letterSpacing: line.letterSpacing ?? 0,
    lineSpacing: line.lineSpacing ?? 1.25,
    backgroundColor: line.backgroundColor,
    backgroundOpacity: line.backgroundOpacity,
  };

  switch (line.preset) {
    case 'pop':
      return <PopWordPreset {...presetProps} />;
    case 'karaoke':
      return <KaraokeHighlightPreset {...presetProps} />;
    case 'typewriter':
      return <TypewriterLinePreset {...presetProps} />;
    case 'glow':
      return <GlowCaptionPreset {...presetProps} />;
    case 'box':
      return <BoxPillPreset {...presetProps} />;
    case 'bounce':
      return <BounceWordPreset {...presetProps} />;
    case 'slideUp':
      return <SlideUpPreset {...presetProps} />;
    case 'wave':
      return <WaveCaptionPreset {...presetProps} />;
    case 'neonSplit':
      return <NeonSplitPreset {...presetProps} />;
    case 'handwritten':
      return <HandwrittenPreset {...presetProps} />;
    case 'monoBox':
      return <MonoBoxPreset {...presetProps} />;
    case 'editorialSerif':
      return <EditorialSerifPreset {...presetProps} />;
    default:
      return <PopWordPreset {...presetProps} />;
  }
};

const SinhalaCaptionComposition: React.FC<SinhalaCaptionCompositionProps> = ({
  videoUrl,
  cleanedAudioUrl,
  lines,
  showSafeZones,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentSec = frame / fps;

  // Find the active line at the current time
  const activeLine = lines.find(
    (l) => currentSec >= l.startSec && currentSec < l.endSec
  );

  const hasStyledPreset = Boolean(
    activeLine &&
      (activeLine.bilingualAnimation || resolveEffectivePreset(activeLine))
  );
  const bgOpacity =
    activeLine?.preset === 'monoBox' || hasStyledPreset
      ? 0
      : (activeLine?.backgroundOpacity ?? 0);
  const bgColor = activeLine?.backgroundColor ?? '#000000';
  const depthEnabled = Boolean(activeLine?.depthEffect && videoUrl);
  const align = activeLine?.textAlign ?? 'center';
  const justifyContent =
    align === 'left'
      ? 'flex-start'
      : align === 'right'
        ? 'flex-end'
        : 'center';

  return (
    <AbsoluteFill style={{ backgroundColor: '#0a0a0a' }}>
      {/* Video layer or placeholder */}
      {videoUrl ? (
        <>
          <OffthreadVideo
            src={videoUrl}
            muted={Boolean(cleanedAudioUrl)}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
          {cleanedAudioUrl && <Audio src={cleanedAudioUrl} />}
        </>
      ) : (
        <AbsoluteFill
          style={{
            background:
              'linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              color: '#4a4a6a',
              fontSize: 32,
              fontFamily: 'Noto Sans Sinhala, sans-serif',
              textAlign: 'center',
            }}
          >
            වීඩියෝව උඩුගත කරන්න
            <br />
            <span style={{ fontSize: 18, opacity: 0.6 }}>
              Upload a video to preview
            </span>
          </div>
        </AbsoluteFill>
      )}

      {/* Active caption line (sits between background video and AI depth foreground) */}
      {activeLine && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: `${activeLine.yOffsetPercent}%`,
            display: 'flex',
            justifyContent,
            padding: '0 6%',
            zIndex: 10,
          }}
        >
          <div
            style={{
              maxWidth: '100%',
              backgroundColor:
                bgOpacity > 0 ? hexToRgba(bgColor, bgOpacity) : 'transparent',
              padding: bgOpacity > 0 ? '14px 26px' : 0,
              borderRadius: bgOpacity > 0 ? 18 : 0,
            }}
          >
            <PresetRenderer line={activeLine} />
          </div>
        </div>
      )}

      {/* AI Depth Caption foreground subject cutout (renders person IN FRONT of text) */}
      {depthEnabled && (
        <DepthForegroundLayer
          videoUrl={videoUrl}
          threshold={activeLine?.depthThreshold ?? 0.45}
        />
      )}

      {/* Safe zone guide */}
      {showSafeZones && (
        <AbsoluteFill
          style={{
            border: '2px dashed rgba(108, 92, 231, 0.5)',
            margin: '5%',
            borderRadius: 8,
            pointerEvents: 'none',
            zIndex: 30,
          }}
        />
      )}
    </AbsoluteFill>
  );
};

export default SinhalaCaptionComposition;
