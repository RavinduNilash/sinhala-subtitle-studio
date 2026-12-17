'use client';

import React from 'react';
import { useCurrentFrame, useVideoConfig, spring } from 'remotion';
import { applyLegacyWordStyleOverride } from '@/lib/wordStyleUtils';
import {
  DEFAULT_LETTER_SPACING_PX,
  DEFAULT_LINE_SPACING,
  DEFAULT_WORD_SPACING_EM,
  getCaptionContainerStyle,
  type PresetProps,
} from './presetTypes';

/**
 * Viral active-word pill box preset (CapCut / Hormozi style).
 * Animates strictly at the whole-word level so Sinhala pillaam & conjuncts remain intact.
 */
const BoxPillPreset: React.FC<PresetProps> = ({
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
        0.04,
        wordLayout,
        words,
        sinhalaGuard
      )}
    >
      {words.map((word) => {
        const isActive =
          currentSec >= word.startSec && currentSec < word.endSec;
        const wordStartFrame = Math.round(word.startSec * fps);

        const popScale = isActive
          ? 1 +
            0.08 *
              spring({
                frame: frame - wordStartFrame,
                fps,
                config: { damping: 10, stiffness: 240, mass: 0.45 },
              })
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
                color: textColor,
                backgroundColor: isActive ? highlightColor : 'transparent',
                padding: '0.08em 0.22em',
                borderRadius: '0.22em',
                WebkitTextStroke:
                  strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : 'none',
                paintOrder: 'stroke fill',
                transform: `scale(${popScale})`,
                display: 'inline-block',
                whiteSpace: 'nowrap',
                textShadow: shadowEnabled
                  ? '0 3px 10px rgba(0,0,0,0.65)'
                  : 'none',
                boxShadow: isActive ? '0 6px 20px rgba(0,0,0,0.35)' : 'none',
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

export default BoxPillPreset;
