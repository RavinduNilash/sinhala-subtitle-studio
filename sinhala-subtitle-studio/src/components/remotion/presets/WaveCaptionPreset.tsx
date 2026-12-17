'use client';

import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { applyLegacyWordStyleOverride } from '@/lib/wordStyleUtils';
import {
  DEFAULT_LETTER_SPACING_PX,
  DEFAULT_LINE_SPACING,
  DEFAULT_WORD_SPACING_EM,
  getCaptionContainerStyle,
  type PresetProps,
} from './presetTypes';

/**
 * Dynamic rhythmic wave preset for promo reels & music edits.
 * Whole Sinhala words ripple smoothly while highlighting the active word.
 */
const WaveCaptionPreset: React.FC<PresetProps> = ({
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
        0.06,
        wordLayout,
        words,
        sinhalaGuard
      )}
    >
      {words.map((word, idx) => {
        const isActive =
          currentSec >= word.startSec && currentSec < word.endSec;
        const phase = currentSec * 6.5 - idx * 0.7;
        const waveY = Math.sin(phase) * (isActive ? 10 : 5);
        const scale = isActive ? 1.1 : 1;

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
                transform: `translateY(${waveY}px) scale(${scale})`,
                display: 'inline-block',
                textShadow: shadowEnabled
                  ? isActive
                    ? `0 0 18px ${highlightColor}, 0 3px 10px rgba(0,0,0,0.65)`
                    : '0 3px 10px rgba(0,0,0,0.65)'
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

export default WaveCaptionPreset;
