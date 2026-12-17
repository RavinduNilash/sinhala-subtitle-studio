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

const KaraokeHighlightPreset: React.FC<PresetProps> = ({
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
        const isActive =
          currentSec >= word.startSec && currentSec < word.endSec;
        const isPast = currentSec >= word.endSec;

        const safeEndSec = Math.max(word.endSec, word.startSec + 0.001);
        const wordProgress = isActive
          ? interpolate(currentSec, [word.startSec, safeEndSec], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            })
          : isPast
            ? 1
            : 0;

        const bgWidth = `${wordProgress * 100}%`;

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
                color: isActive || isPast ? highlightColor : textColor,
                WebkitTextStroke:
                  strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : 'none',
                paintOrder: 'stroke fill',
                position: 'relative',
                display: 'inline-block',
                textShadow: shadowEnabled
                  ? '0 2px 8px rgba(0,0,0,0.6)'
                  : 'none',
              },
            })}
          >
            {/* Highlight background sweep */}
            <span
              style={{
                position: 'absolute',
                left: 0,
                bottom: 0,
                height: '30%',
                width: bgWidth,
                backgroundColor: highlightColor,
                opacity: 0.3,
                borderRadius: 4,
                zIndex: 0,
              }}
            />
            <span style={{ position: 'relative', zIndex: 1 }}>
              {word.text}
            </span>
          </span>
        );
      })}
    </div>
  );
};

export default KaraokeHighlightPreset;
