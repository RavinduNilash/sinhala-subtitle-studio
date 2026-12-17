'use client';

import React from 'react';
import { useCurrentFrame, useVideoConfig, interpolate, Easing } from 'remotion';
import { applyLegacyWordStyleOverride } from '@/lib/wordStyleUtils';
import {
  DEFAULT_LETTER_SPACING_PX,
  DEFAULT_LINE_SPACING,
  DEFAULT_WORD_SPACING_EM,
  getCaptionContainerStyle,
  type PresetProps,
} from './presetTypes';

/**
 * Airy handwritten brush/marker script preset ("IT'S EASY TO FIND / THE JOY IN LIFE").
 * Uses Caveat for Latin paired seamlessly with the selected Sinhala font (e.g., Maname).
 */
const HandwrittenPreset: React.FC<PresetProps> = ({
  words,
  fontFamily,
  fontSize,
  textColor,
  highlightColor,
  strokeColor,
  strokeWidth = 0,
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

  const stackFont = `"Caveat", "${fontFamily}", "Maname", "Noto Sans Sinhala", cursive`;
  const effectiveTracking = letterSpacing !== 0 ? letterSpacing : 3;

  return (
    <div
      style={getCaptionContainerStyle(
        fontSize,
        strokeWidth,
        textAlign,
        wordSpacing,
        lineSpacing,
        effectiveTracking,
        0.06,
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

        const reveal = hasAppeared
          ? interpolate(frame - wordStartFrame, [0, 7], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
              easing: Easing.out(Easing.cubic),
            })
          : 0.18;

        const floatY = hasAppeared
          ? interpolate(frame - wordStartFrame, [0, 7], [10, 0], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
              easing: Easing.out(Easing.cubic),
            })
          : 4;

        const scale = isActive ? 1.04 : 1;

        return (
          <span
            key={word.id}
            style={applyLegacyWordStyleOverride({
              word,
              baseFontFamily: fontFamily,
              baseFontSize: Math.round(fontSize * 1.08),
              baseStrokeWidth: strokeWidth,
              baseStrokeColor: strokeColor,
              sinhalaGuard,
              baseStyle: {
                fontFamily: stackFont,
                fontSize: Math.round(fontSize * 1.08),
                fontWeight: 700,
                fontStyle: 'italic',
                textTransform:
                  sinhalaGuard && /[\u0D80-\u0DFF]/.test(word.text)
                    ? 'none'
                    : 'uppercase',
                color: isActive ? highlightColor : textColor,
                WebkitTextStroke:
                  strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : 'none',
                paintOrder: 'stroke fill',
                opacity: reveal,
                transform: `translateY(${floatY}px) scale(${scale})`,
                display: 'inline-block',
                textShadow: shadowEnabled
                  ? '0 3px 14px rgba(0,0,0,0.48), 0 1px 4px rgba(0,0,0,0.35)'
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

export default HandwrittenPreset;
