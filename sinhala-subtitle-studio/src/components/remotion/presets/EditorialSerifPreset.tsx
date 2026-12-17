'use client';

import React from 'react';
import { useCurrentFrame, useVideoConfig, interpolate, Easing } from 'remotion';
import { applyLegacyWordStyleOverride } from '@/lib/wordStyleUtils';
import {
  alignToJustify,
  DEFAULT_LETTER_SPACING_PX,
  DEFAULT_LINE_SPACING,
  DEFAULT_WORD_SPACING_EM,
  splitWordsIntoTiers,
  type PresetProps,
} from './presetTypes';

/**
 * Luxury editorial serif preset ("Start with" upright white + "an idea" golden italic,
 * or single-word giant italic headline like "Creative" for Depth Captions).
 */
const EditorialSerifPreset: React.FC<PresetProps> = ({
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

  const isVertical = wordLayout === 'vertical';
  const hasSinhala = sinhalaGuard && words.some((w) => /[\u0D80-\u0DFF]/.test(w.text));
  const { topWords, accentWords } = splitWordsIntoTiers(words);
  const isSingleWordHeadline = words.length === 1;
  const justify = alignToJustify(textAlign);
  const alignItems =
    textAlign === 'left'
      ? 'flex-start'
      : textAlign === 'right'
        ? 'flex-end'
        : 'center';

  const stackFont = `"Playfair Display", "${fontFamily}", "Abhaya Libre", "Noto Serif Sinhala", Georgia, serif`;

  const lineStartFrame = Math.round((words[0]?.startSec ?? 0) * fps);
  const entrance = interpolate(frame - lineStartFrame, [0, 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const slideY = interpolate(entrance, [0, 1], [14, 0]);

  const wordGap = Math.max(0, Math.round(fontSize * wordSpacing));
  const tierGap = Math.max(0, Math.round(fontSize * Math.max(0, lineSpacing - 1.02)));
  const accentColor = isSingleWordHeadline ? textColor : highlightColor;
  const hasWarmAccent =
    !isSingleWordHeadline &&
    highlightColor.toLowerCase() !== textColor.toLowerCase();

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems,
        gap: tierGap,
        opacity: entrance,
        transform: `translateY(${slideY}px)`,
      }}
    >
      {/* Top upright serif tier */}
      {topWords.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexDirection: isVertical ? 'column' : 'row',
            flexWrap: isVertical ? 'nowrap' : 'wrap',
            justifyContent: isVertical ? 'center' : justify,
            alignItems: isVertical ? alignItems : 'center',
            columnGap: isVertical ? 0 : wordGap,
            rowGap: Math.round(fontSize * 0.14),
            lineHeight: hasSinhala ? 1.38 : 1.08,
            letterSpacing: hasSinhala
              ? 0
              : letterSpacing !== 0
                ? `${letterSpacing}px`
                : '-0.015em',
          }}
        >
          {topWords.map((word) => {
            const isActive =
              currentSec >= word.startSec && currentSec < word.endSec;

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
                    fontWeight: 600,
                    color: textColor,
                    WebkitTextStroke:
                      strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : 'none',
                    paintOrder: 'stroke fill',
                    display: 'inline-block',
                    transform: isActive ? 'scale(1.03)' : 'scale(1)',
                    textShadow: shadowEnabled
                      ? '0 4px 18px rgba(0,0,0,0.48), 0 1px 4px rgba(0,0,0,0.35)'
                      : 'none',
                  },
                })}
              >
                {word.text}
              </span>
            );
          })}
        </div>
      )}

      {/* Bottom (or solo headline) italic serif tier */}
      {accentWords.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexDirection: isVertical ? 'column' : 'row',
            flexWrap: isVertical ? 'nowrap' : 'wrap',
            justifyContent: isVertical ? 'center' : justify,
            alignItems: isVertical ? alignItems : 'center',
            columnGap: isVertical ? 0 : wordGap,
            rowGap: Math.round(fontSize * 0.14),
            lineHeight: hasSinhala ? 1.38 : 1.06,
            letterSpacing: hasSinhala
              ? 0
              : letterSpacing !== 0
                ? `${letterSpacing}px`
                : '-0.02em',
          }}
        >
          {accentWords.map((word) => {
            const isActive =
              currentSec >= word.startSec && currentSec < word.endSec;
            const scale = isActive ? 1.04 : 1;

            const textShadow = hasWarmAccent
              ? shadowEnabled
                ? `0 0 16px ${accentColor}66, 0 4px 16px rgba(0,0,0,0.5)`
                : `0 0 14px ${accentColor}55`
              : shadowEnabled
                ? '0 6px 22px rgba(0,0,0,0.42), 0 1px 5px rgba(0,0,0,0.3)'
                : 'none';

            return (
              <span
                key={word.id}
                style={applyLegacyWordStyleOverride({
                  word,
                  baseFontFamily: fontFamily,
                  baseFontSize: isSingleWordHeadline
                    ? fontSize
                    : Math.round(fontSize * 1.04),
                  baseStrokeWidth: strokeWidth,
                  baseStrokeColor: strokeColor,
                  sinhalaGuard,
                  baseStyle: {
                    fontFamily: stackFont,
                    fontSize: isSingleWordHeadline
                      ? fontSize
                      : Math.round(fontSize * 1.04),
                    fontWeight: 600,
                    fontStyle: 'italic',
                    color: accentColor,
                    WebkitTextStroke:
                      strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : 'none',
                    paintOrder: 'stroke fill',
                    display: 'inline-block',
                    transform: `scale(${scale})`,
                    textShadow,
                  },
                })}
              >
                {word.text}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default EditorialSerifPreset;
