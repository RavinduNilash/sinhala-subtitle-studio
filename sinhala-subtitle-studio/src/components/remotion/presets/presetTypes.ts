import type React from 'react';
import type {
  CaptionTextAlign,
  WordLayoutMode,
  WordToken,
} from '@/types/caption';
import { containsSinhala } from '@/lib/sinhalaTextUtils';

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
  wordLayout?: WordLayoutMode;
  sinhalaGuard?: boolean;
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
 * captions (word spacing, letter spacing, line spacing, and horizontal/vertical word flow).
 */
export function getCaptionContainerStyle(
  fontSize: number,
  strokeWidth = 2,
  textAlign: CaptionTextAlign = 'center',
  wordSpacing = DEFAULT_WORD_SPACING_EM,
  lineSpacing = DEFAULT_LINE_SPACING,
  letterSpacing = DEFAULT_LETTER_SPACING_PX,
  extraHorizontalEm = 0,
  wordLayout: WordLayoutMode = 'horizontal',
  words?: WordToken[],
  sinhalaGuard = true
): React.CSSProperties {
  const columnGap = Math.max(
    0,
    Math.round(fontSize * (wordSpacing + extraHorizontalEm) + strokeWidth * 1.5)
  );
  const rowGap = Math.max(
    wordLayout === 'vertical' ? Math.round(fontSize * 0.14) : 0,
    Math.round(fontSize * Math.max(0, lineSpacing - 1) + strokeWidth * 1.5)
  );

  const hasSinhala =
    sinhalaGuard && Boolean(words?.some((w) => containsSinhala(w.text)));
  const safeLetterSpacing = hasSinhala ? 0 : letterSpacing;
  const safeLineHeight = hasSinhala
    ? Math.max(1.35, Math.min(1.6, lineSpacing))
    : Math.max(0.95, Math.min(1.5, lineSpacing));

  const isVertical = wordLayout === 'vertical';
  const alignFlex = alignToJustify(textAlign);

  return {
    display: 'flex',
    flexDirection: isVertical ? 'column' : 'row',
    flexWrap: isVertical ? 'nowrap' : 'wrap',
    justifyContent: isVertical ? 'center' : alignFlex,
    alignItems: isVertical ? alignFlex : 'center',
    columnGap: isVertical ? 0 : columnGap,
    rowGap,
    lineHeight: safeLineHeight,
    letterSpacing: safeLetterSpacing !== 0 ? `${safeLetterSpacing}px` : undefined,
  };
}
