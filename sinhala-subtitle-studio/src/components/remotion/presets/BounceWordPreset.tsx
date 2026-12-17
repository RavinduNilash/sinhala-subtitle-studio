'use client';

import React from 'react';
import { useCurrentFrame, useVideoConfig, spring, interpolate } from 'remotion';
import { applyLegacyWordStyleOverride } from '@/lib/wordStyleUtils';
import {
  DEFAULT_LETTER_SPACING_PX,
  DEFAULT_LINE_SPACING,
  DEFAULT_WORD_SPACING_EM,
  getCaptionContainerStyle,
  type PresetProps,
} from './presetTypes';

/**
 * Energetic active-word bounce preset.
 * Whole words spring upward when spoken without splitting Sinhala characters.
 */
const BounceWordPreset: React.FC<PresetProps> = ({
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
        0.08,
        wordLayout,
        words,
        sinhalaGuard
      )}
    >
      {words.map((word) => {
        const isActive =
          currentSec >= word.startSec && currentSec < word.endSec;
        const wordStartFrame = Math.round(word.startSec * fps);

        const bounceProgress = isActive
          ? spring({
              frame: frame - wordStartFrame,
              fps,
              config: { damping: 8, stiffness: 260, mass: 0.45 },
            })
          : 0;

        const translateY = isActive
          ? interpolate(bounceProgress, [0, 1], [12, -12])
          : 0;
        const scale = isActive
          ? interpolate(bounceProgress, [0, 1], [0.96, 1.1])
          : 1;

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
                transform: `translateY(${translateY}px) scale(${scale})`,
                display: 'inline-block',
                whiteSpace: 'nowrap',
                textShadow: shadowEnabled
                  ? '0 4px 12px rgba(0,0,0,0.7)'
                  : 'none',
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

export default BounceWordPreset;
