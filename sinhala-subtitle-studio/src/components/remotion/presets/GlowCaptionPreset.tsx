'use client';

import React from 'react';
import { useCurrentFrame, useVideoConfig, interpolate } from 'remotion';
import { applyLegacyWordStyleOverride } from '@/lib/wordStyleUtils';
import {
  DEFAULT_LETTER_SPACING_PX,
  DEFAULT_LINE_SPACING,
  DEFAULT_WORD_SPACING_EM,
  getCaptionContainerStyle,
  hexToRgba,
  type PresetProps,
} from './presetTypes';

const GlowCaptionPreset: React.FC<PresetProps> = ({
  words,
  fontFamily,
  fontSize,
  textColor,
  highlightColor,
  strokeColor,
  strokeWidth = 2,
  shadowEnabled = true,
  textAlign = 'center',
  wordLayout = 'horizontal',
  sinhalaGuard = true,
  wordSpacing = DEFAULT_WORD_SPACING_EM,
  letterSpacing = DEFAULT_LETTER_SPACING_PX,
  lineSpacing = DEFAULT_LINE_SPACING,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentSec = frame / fps;

  return (
    <div
      style={getCaptionContainerStyle(
        fontSize,
        strokeWidth,
        textAlign,
        wordSpacing,
        lineSpacing,
        letterSpacing,
        0.05,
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

        const opacity = hasAppeared
          ? interpolate(frame - wordStartFrame, [0, 5], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            })
          : 0;

        const wordEndFrame = Math.max(
          Math.round(word.endSec * fps),
          wordStartFrame + 1
        );

        const glowIntensity = isActive
          ? interpolate(frame, [wordStartFrame, wordEndFrame], [0.6, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            })
          : hasAppeared
            ? 0.3
            : 0;

        const darkEdge = shadowEnabled
          ? '0 2px 4px rgba(0,0,0,0.88), 0 4px 12px rgba(0,0,0,0.62)'
          : '';
        const neonHalo = `0 0 ${Math.round(14 * glowIntensity)}px ${hexToRgba(highlightColor, 0.52)}, 0 0 ${Math.round(34 * glowIntensity)}px ${hexToRgba(highlightColor, 0.3)}`;
        const shadow = isActive
          ? darkEdge
            ? `${darkEdge}, ${neonHalo}`
            : neonHalo
          : darkEdge || 'none';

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
                fontFamily,
                fontSize,
                fontWeight: 700,
                color: isActive ? highlightColor : textColor,
                WebkitTextStroke:
                  strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : 'none',
                paintOrder: 'stroke fill',
                opacity,
                display: 'inline-block',
                textShadow: shadow,
                transition: 'color 0.1s ease',
              },
            })}
          >
            {word.text}
          </span>
        );
      })}
    </div>
  );
};

export default GlowCaptionPreset;
