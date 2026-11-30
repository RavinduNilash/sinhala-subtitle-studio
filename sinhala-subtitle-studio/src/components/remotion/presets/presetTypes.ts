import type React from 'react';
import type { CaptionTextAlign, WordToken } from '@/types/caption';

export const DEFAULT_WORD_SPACING_EM = 0.35;
export const DEFAULT_LETTER_SPACING_PX = 0;
export const DEFAULT_LINE_SPACING = 1.25;

export interface PresetProps {
  words: WordToken[];
  fontFamily: string;
  fontSize: number;
  textColor: string;
  highlightColor: string;
  strokeColor: string;
  strokeWidth?: number;
  shadowEnabled?: boolean;
  textAlign?: CaptionTextAlign;
  wordSpacing?: number;
  letterSpacing?: number;
  lineSpacing?: number;
  backgroundColor?: string;
  backgroundOpacity?: number;
}

/**
 * Splits whole words into two visual tiers (lead words on top, emphasis words on bottom)
 * without ever splitting a Sinhala word mid-character.
 */
export function splitWordsIntoTiers(words: WordToken[]): {
  topWords: WordToken[];
  accentWords: WordToken[];
} {
  if (words.length <= 1) {
    return { topWords: [], accentWords: words };
  }
  const splitAt =
    words.length <= 3 ? words.length - 1 : Math.ceil(words.length / 2);
  return {
    topWords: words.slice(0, splitAt),
    accentWords: words.slice(splitAt),
  };
}

export function alignToJustify(
  textAlign?: CaptionTextAlign
): 'flex-start' | 'center' | 'flex-end' {
  if (textAlign === 'left') return 'flex-start';
  if (textAlign === 'right') return 'flex-end';
  return 'center';
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(255, 255, 255, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Computes stroke-aware, user-adjustable flex spacing for whole-word Sinhala
 * captions (word spacing, letter spacing, and line spacing).
 */
export function getCaptionContainerStyle(
  fontSize: number,
  strokeWidth = 2,
  textAlign: CaptionTextAlign = 'center',
  wordSpacing = DEFAULT_WORD_SPACING_EM,
  lineSpacing = DEFAULT_LINE_SPACING,
  letterSpacing = DEFAULT_LETTER_SPACING_PX,
  extraHorizontalEm = 0
): React.CSSProperties {
  const columnGap = Math.max(
    0,
    Math.round(fontSize * (wordSpacing + extraHorizontalEm) + strokeWidth * 1.5)
  );
  const rowGap = Math.max(
    0,
    Math.round(fontSize * Math.max(0, lineSpacing - 1) + strokeWidth * 1.5)
  );

  return {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: alignToJustify(textAlign),
    alignItems: 'center',
    columnGap,
    rowGap,
    lineHeight: Math.max(0.95, Math.min(1.4, lineSpacing)),
    letterSpacing: letterSpacing !== 0 ? `${letterSpacing}px` : undefined,
  };
}
