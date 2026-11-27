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
}

export function alignToJustify(
  textAlign?: CaptionTextAlign
): 'flex-start' | 'center' | 'flex-end' {
  if (textAlign === 'left') return 'flex-start';
  if (textAlign === 'right') return 'flex-end';
  return 'center';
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
