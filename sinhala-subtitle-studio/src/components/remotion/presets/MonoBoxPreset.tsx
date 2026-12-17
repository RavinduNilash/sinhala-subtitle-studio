'use client';

import React from 'react';
import { useCurrentFrame, useVideoConfig, interpolate } from 'remotion';
import { applyLegacyWordStyleOverride } from '@/lib/wordStyleUtils';
import {
  DEFAULT_LETTER_SPACING_PX,
  DEFAULT_LINE_SPACING,
  DEFAULT_WORD_SPACING_EM,
  getCaptionContainerStyle,
  type PresetProps,
} from './presetTypes';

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
  if (Number.isNaN(num)) return `rgba(255, 255, 255, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Minimalist sharp-cornered editorial label box ("IF THERE'S ONLY").
 * Solid white banner with clean wide-tracked monospace uppercase typography.
 */
const MonoBoxPreset: React.FC<PresetProps> = ({
  words,
  fontFamily,
  fontSize,
  textColor,
  highlightColor,
  strokeColor,
  strokeWidth = 0,
  shadowEnabled = false,
  textAlign = 'center',
  wordLayout = 'horizontal',
  sinhalaGuard = true,
  wordSpacing = DEFAULT_WORD_SPACING_EM,
  letterSpacing = DEFAULT_LETTER_SPACING_PX,
  lineSpacing = DEFAULT_LINE_SPACING,
  backgroundColor = '#FFFFFF',
  backgroundOpacity = 1,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentSec = frame / fps;

  const stackFont = `"Space Mono", "${fontFamily}", "Yaldevi", "Noto Sans Sinhala", monospace`;
  const effectiveTracking = letterSpacing !== 0 ? letterSpacing : 4;
  // Default to crisp opaque box even if user switches preset while opacity was 0
  const boxAlpha = backgroundOpacity > 0 ? backgroundOpacity : 1;
  const boxColor =
    backgroundOpacity > 0 ? backgroundColor : '#FFFFFF';

  const padY = Math.round(fontSize * 0.44);
  const padX = Math.round(fontSize * 0.95);

  const lineStartFrame = Math.round((words[0]?.startSec ?? 0) * fps);
  const boxOpacity = interpolate(frame - lineStartFrame, [0, 4], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        display: 'inline-block',
        backgroundColor: hexToRgba(boxColor, boxAlpha),
        padding: `${padY}px ${padX}px`,
        borderRadius: 0,
        opacity: boxOpacity,
        boxShadow: shadowEnabled ? '0 10px 30px rgba(0,0,0,0.35)' : 'none',
      }}
    >
      <div
        style={getCaptionContainerStyle(
          fontSize,
          strokeWidth,
          textAlign,
          wordSpacing,
          lineSpacing,
          effectiveTracking,
          0.08,
          wordLayout,
          words,
          sinhalaGuard
        )}
      >
        {words.map((word) => {
          const isActive =
            currentSec >= word.startSec && currentSec < word.endSec;
          const hasAppeared = currentSec >= word.startSec;
          const wordStartFrame = Math.round(word.startSec * fps);

          const wordOpacity = hasAppeared
            ? interpolate(frame - wordStartFrame, [0, 4], [0.4, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              })
            : 0.35;

          return (
            <span
              key={word.id}
              style={applyLegacyWordStyleOverride({
                word,
                baseFontFamily: fontFamily,
                baseFontSize: fontSize,
                baseStrokeWidth: strokeWidth,
                baseStrokeColor: strokeColor,
                sinhalaGuard,
                baseStyle: {
                  fontFamily: stackFont,
                  fontSize,
                  fontWeight: 500,
                  textTransform:
                    sinhalaGuard && /[\u0D80-\u0DFF]/.test(word.text)
                      ? 'none'
                      : 'uppercase',
                  color: isActive ? highlightColor : textColor,
                  WebkitTextStroke:
                    strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : 'none',
                  paintOrder: 'stroke fill',
                  opacity: wordOpacity,
                  display: 'inline-block',
                },
              })}
            >
              {word.text}
            </span>
          );
        })}
      </div>
    </div>
  );
};

export default MonoBoxPreset;
