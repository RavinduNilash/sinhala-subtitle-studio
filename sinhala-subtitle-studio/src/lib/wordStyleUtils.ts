import type React from 'react';
import type {
  CaptionLine,
  WordStyleOverride,
  WordToken,
} from '@/types/caption';
import {
  containsSinhala,
  getSinhalaFontBoxMetrics,
} from '@/lib/sinhalaTextUtils';

export interface QuickWordStylePreset {
  id: string;
  label: string;
  previewBg: string;
  previewText: string;
  style: WordStyleOverride;
}

/** 1-click quick per-word emphasis looks */
export const QUICK_WORD_STYLE_PRESETS: QuickWordStylePreset[] = [
  {
    id: 'blue-pop',
    label: 'Blue Pop',
    previewBg: '#1e293b',
    previewText: '#6882D6',
    style: {
      textColor: '#6882D6',
      bgColor: undefined,
      fontSizeScale: 1.32,
      fontWeight: 900,
    },
  },
  {
    id: 'pink-pill',
    label: 'Pink Pill',
    previewBg: '#E67A8E',
    previewText: '#FFFFFF',
    style: {
      textColor: '#FFFFFF',
      bgColor: '#E67A8E',
      bgRadiusPx: 12,
      fontWeight: 700,
    },
  },
  {
    id: 'gold-highlight',
    label: 'Gold Pop',
    previewBg: '#1e293b',
    previewText: '#FFD93D',
    style: {
      textColor: '#FFD93D',
      bgColor: undefined,
      fontSizeScale: 1.24,
      fontWeight: 900,
    },
  },
  {
    id: 'orange-block',
    label: 'Orange Tag',
    previewBg: '#FF4D00',
    previewText: '#000000',
    style: {
      textColor: '#000000',
      bgColor: '#FF4D00',
      bgRadiusPx: 4,
      fontWeight: 900,
      tiltAngle: -2,
    },
  },
  {
    id: 'white-pill',
    label: 'White Pill',
    previewBg: '#FFFFFF',
    previewText: '#111111',
    style: {
      textColor: '#111111',
      bgColor: '#FFFFFF',
      bgRadiusPx: 14,
      fontWeight: 900,
    },
  },
];

/** Returns true if a word has any active per-word visual override */
export function hasCustomWordStyle(word: WordToken): boolean {
  const s = word.style;
  if (!s) return false;
  return Boolean(
    s.preset ||
      s.stylePresetId ||
      s.stylePreset ||
      s.bilingualAnimation ||
      s.blockTheme ||
      s.calloutDirection ||
      s.lowerThirdBanner !== undefined ||
      s.timingMode ||
      s.fontFamily ||
      s.fontSize !== undefined ||
      (s.fontSizeScale !== undefined && Math.abs(s.fontSizeScale - 1) > 0.01) ||
      s.textColor ||
      s.highlightColor ||
      s.bgColor ||
      (s.backgroundOpacity !== undefined && s.backgroundOpacity > 0) ||
      s.fontWeight ||
      s.italic ||
      (s.tiltAngle !== undefined && Math.abs(s.tiltAngle) > 0.05) ||
      s.strokeColor ||
      s.strokeWidth !== undefined ||
      s.shadowEnabled !== undefined ||
      (s.letterSpacing !== undefined && s.letterSpacing !== 0) ||
      s.strikethrough
  );
}

/**
 * Returns true if any word in the line overrides its animation preset, gallery style,
 * studio template, or full box/stroke/font-size settings so the line should render
 * each word via its own effective style pipeline.
 */
export function lineHasMixedWordStyles(line: CaptionLine): boolean {
  return line.words.some((w) => {
    const s = w.style;
    if (!s) return false;
    return Boolean(
      s.preset ||
        s.stylePresetId ||
        s.stylePreset ||
        s.bilingualAnimation ||
        s.blockTheme ||
        s.calloutDirection ||
        s.lowerThirdBanner !== undefined ||
        s.timingMode ||
        s.fontSize !== undefined ||
        s.highlightColor ||
        s.strokeWidth !== undefined ||
        s.shadowEnabled !== undefined ||
        s.backgroundOpacity !== undefined ||
        s.letterSpacing !== undefined
    );
  });
}

/**
 * Builds an effective 1-word virtual CaptionLine by merging a word's WordStyleOverride
 * cleanly on top of its parent CaptionLine.
 *
 * Notice: when a word explicitly picks a style family (bilingualAnimation, stylePreset,
 * or legacy Studio Template preset), mutually exclusive parent style families are cleared
 * so the word renders strictly with its chosen style!
 */
export function buildEffectiveWordLine(
  line: CaptionLine,
  word: WordToken,
  wordIndex: number
): CaptionLine {
  const s = word.style;
  if (!s) {
    return {
      ...line,
      words: [word],
    };
  }

  const choseBilingual = Boolean(s.bilingualAnimation);
  const choseGallery = Boolean(s.stylePresetId || s.stylePreset) && !choseBilingual;
  const choseLegacy = Boolean(s.preset) && !choseBilingual && !choseGallery;

  const effectivePreset = s.preset ?? line.preset;
  const effectiveStylePresetId = choseBilingual || choseLegacy
    ? undefined
    : (s.stylePresetId ?? line.stylePresetId);
  const effectiveStylePreset = choseBilingual || choseLegacy
    ? undefined
    : (s.stylePreset ?? line.stylePreset);
  const effectiveBilingual = choseGallery || choseLegacy
    ? undefined
    : (s.bilingualAnimation ?? line.bilingualAnimation);

  const effectiveFontSize =
    s.fontSize !== undefined
      ? s.fontSize
      : s.fontSizeScale !== undefined
        ? Math.round(line.fontSize * Math.max(0.5, Math.min(2.0, s.fontSizeScale)))
        : line.fontSize;

  // For container-level bilingual animations (wipe bar, speech bubble, lower-third),
  // start that word's entrance cleanly at the word's own startSec in word timing mode
  const effectiveTimingMode = s.timingMode ?? line.timingMode;
  const virtualStartSec =
    effectiveTimingMode === 'line'
      ? line.startSec
      : wordIndex === 0
        ? Math.min(word.startSec, line.startSec)
        : word.startSec;

  // Strip already-merged line-level style keys from the nested word copy so
  // renderers don't double-apply tilt/fontSizeScale/bgColor on top of virtual line props
  const cleanedWord: WordToken = {
    ...word,
    strikethrough: s.strikethrough ?? word.strikethrough,
    stackOrder: wordIndex,
    style: {
      ...(s.fontWeight ? { fontWeight: s.fontWeight } : {}),
      ...(s.italic !== undefined ? { italic: s.italic } : {}),
      ...(s.bgColor && !effectiveBilingual && !effectiveStylePresetId && !effectiveStylePreset
        ? { bgColor: s.bgColor, bgRadiusPx: s.bgRadiusPx }
        : {}),
      ...(s.strikethrough && !effectiveBilingual ? { strikethrough: true } : {}),
      ...(s.tiltAngle !== undefined && !effectiveBilingual ? { tiltAngle: s.tiltAngle } : {}),
    },
  };

  return {
    ...line,
    id: `${line.id}__w${wordIndex}`,
    startSec: virtualStartSec,
    endSec: line.endSec,
    words: [cleanedWord],
    preset: effectivePreset,
    stylePresetId: effectiveStylePresetId,
    stylePreset: effectiveStylePreset,
    bilingualAnimation: effectiveBilingual,
    blockTheme: s.blockTheme ?? line.blockTheme,
    tiltAngle: s.tiltAngle ?? line.tiltAngle,
    calloutDirection: s.calloutDirection ?? line.calloutDirection,
    lowerThirdBanner: s.lowerThirdBanner ?? line.lowerThirdBanner,
    strikethroughEnabled:
      s.strikethrough !== undefined ? s.strikethrough : line.strikethroughEnabled,
    timingMode: effectiveTimingMode,
    fontFamily: s.fontFamily ?? line.fontFamily,
    fontSize: effectiveFontSize,
    textColor: s.textColor ?? line.textColor,
    highlightColor: s.highlightColor ?? line.highlightColor,
    strokeColor: s.strokeColor ?? line.strokeColor,
    strokeWidth: s.strokeWidth ?? line.strokeWidth,
    backgroundColor: s.bgColor ?? line.backgroundColor,
    backgroundOpacity:
      s.backgroundOpacity !== undefined
        ? s.backgroundOpacity
        : s.bgColor && !effectiveBilingual && !effectiveStylePresetId
          ? 1
          : line.backgroundOpacity,
    shadowEnabled: s.shadowEnabled ?? line.shadowEnabled,
    letterSpacing: s.letterSpacing ?? line.letterSpacing,
  };
}

/** Resolves effective font size for a word applying any per-word fontSize or fontSizeScale */
export function resolveWordFontSize(word: WordToken, baseFontSize: number): number {
  if (word.style?.fontSize !== undefined && Number.isFinite(word.style.fontSize)) {
    return Math.round(word.style.fontSize);
  }
  const mult = word.style?.fontSizeScale;
  if (mult && Number.isFinite(mult) && mult > 0) {
    return Math.round(baseFontSize * Math.max(0.5, Math.min(2.0, mult)));
  }
  return baseFontSize;
}

/**
 * Computes Sinhala-safe padding metrics when a word has a custom background pill/box
 * so upper/lower vowel signs (ispilla, kombuwa, papilla) never clip.
 */
export function getCustomWordBoxPadding(
  word: WordToken,
  wordFontSize: number,
  fontFamily: string,
  scale: number,
  sinhalaGuard = true
): { padX: number; padTop: number; padBottom: number; radiusPx: number } {
  const s = word.style;
  if (!s?.bgColor) {
    return { padX: 0, padTop: 0, padBottom: 0, radiusPx: 0 };
  }
  const hasSi = sinhalaGuard && containsSinhala(word.text);
  const metrics = getSinhalaFontBoxMetrics(s.fontFamily ?? fontFamily);
  const padX = Math.round(wordFontSize * 0.28);
  const padTop = Math.max(
    Math.round(6 * scale),
    Math.ceil(wordFontSize * (hasSi ? metrics.padTopEm : 0.12))
  );
  const padBottom = Math.max(
    Math.round(6 * scale),
    Math.ceil(wordFontSize * (hasSi ? metrics.padBottomEm : 0.1))
  );
  const radiusPx = Math.round((s.bgRadiusPx ?? 12) * scale);
  return { padX, padTop, padBottom, radiusPx };
}

/**
 * Merges a word's custom WordStyleOverride cleanly onto a legacy preset's span style.
 */
export function applyLegacyWordStyleOverride(params: {
  word: WordToken;
  baseStyle: React.CSSProperties;
  baseFontFamily: string;
  baseFontSize: number;
  baseStrokeWidth: number;
  baseStrokeColor: string;
  sinhalaGuard?: boolean;
}): React.CSSProperties {
  const {
    word,
    baseStyle,
    baseFontFamily,
    baseFontSize,
    baseStrokeWidth,
    sinhalaGuard = true,
  } = params;

  const s = word.style;
  if (!s || !hasCustomWordStyle(word)) return baseStyle;

  const next: React.CSSProperties = { ...baseStyle };
  const wordFontSize = resolveWordFontSize(word, baseFontSize);

  if (s.fontFamily) {
    next.fontFamily = `"${s.fontFamily}", "${baseFontFamily}", "Noto Sans Sinhala", sans-serif`;
  }
  if (s.fontSizeScale !== undefined && Math.abs(s.fontSizeScale - 1) > 0.01) {
    next.fontSize = wordFontSize;
  }
  if (s.textColor) {
    next.color = s.textColor;
  }
  if (s.fontWeight) {
    next.fontWeight = s.fontWeight;
  }
  if (s.italic !== undefined) {
    next.fontStyle = s.italic ? 'italic' : 'normal';
  }
  if (s.strokeColor && baseStrokeWidth > 0) {
    next.WebkitTextStroke = `${baseStrokeWidth}px ${s.strokeColor}`;
  }
  if (s.bgColor) {
    const pad = getCustomWordBoxPadding(
      word,
      wordFontSize,
      s.fontFamily ?? baseFontFamily,
      1,
      sinhalaGuard
    );
    next.backgroundColor = s.bgColor;
    next.paddingTop = pad.padTop;
    next.paddingBottom = pad.padBottom;
    next.paddingLeft = pad.padX;
    next.paddingRight = pad.padX;
    next.borderRadius = pad.radiusPx;
    if (!s.strokeColor) {
      next.WebkitTextStroke = 'none';
      next.textShadow = 'none';
    }
  }
  if (s.tiltAngle && Math.abs(s.tiltAngle) > 0.05) {
    const existingTransform =
      typeof next.transform === 'string' && next.transform !== 'none'
        ? `${next.transform} `
        : '';
    next.transform = `${existingTransform}rotate(${s.tiltAngle.toFixed(1)}deg)`;
  }
  if (s.strikethrough) {
    next.textDecoration = 'line-through';
    next.textDecorationThickness = `${Math.max(3, Math.round(wordFontSize * 0.075))}px`;
  }

  return next;
}
