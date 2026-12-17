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
 * Smooth cinematic slide-up word reveal preset.
 * Whole Sinhala words glide up gently as they become active.
 */
const SlideUpPreset: React.FC<PresetProps> = ({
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
        0,
        wordLayout,
        words,
        sinhalaGuard
      )}
    >
      {words.map((word) => {
        const wordStartFrame = Math.round(word.startSec * fps);
        const hasAppeared = currentSec >= word.startSec;
        const isActive =
          currentSec >= word.startSec && currentSec < word.endSec;

        const progress = hasAppeared
          ? interpolate(frame - wordStartFrame, [0, 8], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
              easing: Easing.out(Easing.cubic),
            })
          : 0;

        const translateY = interpolate(progress, [0, 1], [28, 0]);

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
                opacity: progress,
                transform: `translateY(${translateY}px)`,
                display: 'inline-block',
                textShadow: shadowEnabled
                  ? '0 3px 10px rgba(0,0,0,0.65)'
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

export default SlideUpPreset;
