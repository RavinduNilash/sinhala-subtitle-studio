'use client';

import React from 'react';
import { useCurrentFrame, useVideoConfig, spring, interpolate } from 'remotion';
import {
  alignToJustify,
  DEFAULT_LETTER_SPACING_PX,
  DEFAULT_LINE_SPACING,
  DEFAULT_WORD_SPACING_EM,
  hexToRgba,
  splitWordsIntoTiers,
  type PresetProps,
} from './presetTypes';

/**
 * Modern 2-tier split neon preset ("reach the" white bold + "unlimited" giant slanted neon glow).
 * Strictly animates whole words so Sinhala vowel signs & conjuncts render intact.
 */
const NeonSplitPreset: React.FC<PresetProps> = ({
  words,
  fontFamily,
  fontSize,
  textColor,
  highlightColor,
  strokeColor,
  strokeWidth = 0,
  shadowEnabled = true,
  textAlign = 'center',
  wordSpacing = DEFAULT_WORD_SPACING_EM,
  letterSpacing = DEFAULT_LETTER_SPACING_PX,
  lineSpacing = DEFAULT_LINE_SPACING,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentSec = frame / fps;

  const { topWords, accentWords } = splitWordsIntoTiers(words);
  const justify = alignToJustify(textAlign);
  const alignItems =
    textAlign === 'left'
      ? 'flex-start'
      : textAlign === 'right'
        ? 'flex-end'
        : 'center';

  const topFontSize = Math.round(fontSize * 0.78);
  const accentFontSize = Math.round(fontSize * 1.24);
  const stackFont = `"Montserrat", "${fontFamily}", "Noto Sans Sinhala", sans-serif`;

  const lineStartFrame = Math.round((words[0]?.startSec ?? 0) * fps);
  const entranceOpacity = interpolate(frame - lineStartFrame, [0, 5], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const topGap = Math.max(0, Math.round(topFontSize * wordSpacing));
  const accentGap = Math.max(0, Math.round(accentFontSize * (wordSpacing * 0.9)));
  const tierGap = Math.max(
    -Math.round(fontSize * 0.12),
    Math.round(fontSize * (lineSpacing - 1.12))
  );

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems,
        gap: tierGap,
        opacity: entranceOpacity,
      }}
    >
      {/* Top lead tier — clean bold white */}
      {topWords.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: justify,
            alignItems: 'center',
            columnGap: topGap,
            rowGap: Math.round(topFontSize * 0.15),
            lineHeight: 1.05,
            letterSpacing: letterSpacing !== 0 ? `${letterSpacing}px` : '-0.02em',
          }}
        >
          {topWords.map((word) => {
            const isActive =
              currentSec >= word.startSec && currentSec < word.endSec;
            const wordStartFrame = Math.round(word.startSec * fps);
            const pop = isActive
              ? 1 +
                0.05 *
                  spring({
                    frame: frame - wordStartFrame,
                    fps,
                    config: { damping: 14, stiffness: 260, mass: 0.45 },
                  })
              : 1;

            return (
              <span
                key={word.id}
                style={{
                  fontFamily: stackFont,
                  fontSize: topFontSize,
                  fontWeight: 800,
                  color: textColor,
                  WebkitTextStroke:
                    strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : 'none',
                  paintOrder: 'stroke fill',
                  display: 'inline-block',
                  transform: `scale(${pop})`,
                  textShadow: shadowEnabled
                    ? '0 4px 16px rgba(0,0,0,0.65), 0 1px 4px rgba(0,0,0,0.45)'
                    : 'none',
                }}
              >
                {word.text}
              </span>
            );
          })}
        </div>
      )}

      {/* Bottom emphasis tier — giant slanted radiant neon glow */}
      {accentWords.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: justify,
            alignItems: 'center',
            columnGap: accentGap,
            rowGap: Math.round(accentFontSize * 0.12),
            lineHeight: 1.0,
            letterSpacing: letterSpacing !== 0 ? `${letterSpacing}px` : '-0.025em',
          }}
        >
          {accentWords.map((word) => {
            const isActive =
              currentSec >= word.startSec && currentSec < word.endSec;
            const wordStartFrame = Math.round(word.startSec * fps);
            const pop = isActive
              ? 1 +
                0.06 *
                  spring({
                    frame: frame - wordStartFrame,
                    fps,
                    config: { damping: 12, stiffness: 240, mass: 0.45 },
                  })
              : 1;

            const glowPower = isActive ? 1.18 : 0.9;
            // Paint crisp dark contrast edge FIRST (on top of outer glow) so
            // Sinhala letter counters and edges stay razor-clear against any background.
            const darkEdge = shadowEnabled
              ? '0 2px 4px rgba(0,0,0,0.88), 0 4px 14px rgba(0,0,0,0.62), '
              : '';
            const softNeonHalo = `0 0 ${Math.round(14 * glowPower)}px ${hexToRgba(highlightColor, 0.48)}, 0 0 ${Math.round(36 * glowPower)}px ${hexToRgba(highlightColor, 0.28)}`;

            return (
              <span
                key={word.id}
                style={{
                  fontFamily: stackFont,
                  fontSize: accentFontSize,
                  fontWeight: 800,
                  fontStyle: 'normal',
                  color: highlightColor,
                  WebkitTextStroke:
                    strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : 'none',
                  paintOrder: 'stroke fill',
                  display: 'inline-block',
                  transform: `scale(${pop}) skewX(-9deg)`,
                  textShadow: `${darkEdge}${softNeonHalo}`,
                }}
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

export default NeonSplitPreset;
