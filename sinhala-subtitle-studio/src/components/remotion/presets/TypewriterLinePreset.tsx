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

const TypewriterLinePreset: React.FC<PresetProps> = ({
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
      {words.map((word, idx) => {
        const hasAppeared = currentSec >= word.startSec;
        const wordStartFrame = Math.round(word.startSec * fps);

        const opacity = hasAppeared
          ? interpolate(frame - wordStartFrame, [0, 6], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            })
          : 0;

        const translateX = hasAppeared
          ? interpolate(frame - wordStartFrame, [0, 6], [20, 0], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            })
          : 20;

        const isLatest =
          hasAppeared &&
          (idx === words.length - 1 ||
            currentSec < (words[idx + 1]?.startSec ?? Infinity));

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
                color: isLatest ? highlightColor : textColor,
                WebkitTextStroke:
                  strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : 'none',
                paintOrder: 'stroke fill',
                opacity,
                transform: `translateX(${translateX}px)`,
                display: 'inline-block',
                textShadow: shadowEnabled
                  ? '0 2px 8px rgba(0,0,0,0.6)'
                  : 'none',
                borderRight: isLatest ? `3px solid ${highlightColor}` : 'none',
                paddingRight: isLatest ? 4 : 0,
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

export default TypewriterLinePreset;
