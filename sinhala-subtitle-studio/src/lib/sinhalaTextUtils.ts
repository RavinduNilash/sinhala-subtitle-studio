import type { WordToken } from '@/types/caption';

const SINHALA_CHAR_RE = /[\u0D80-\u0DFF]/;
const LATIN_CHAR_RE = /[A-Za-z0-9]/;
const ZWJ = '\u200D';

let cachedSegmenter: Intl.Segmenter | null | undefined;

function getSinhalaSegmenter(): Intl.Segmenter | null {
  if (cachedSegmenter !== undefined) return cachedSegmenter;
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    cachedSegmenter = new Intl.Segmenter('si', { granularity: 'grapheme' });
  } else {
    cachedSegmenter = null;
  }
  return cachedSegmenter;
}

/**
 * Mandatory Sinhala Typography Invariant #1:
 * Segment Sinhala strings strictly into grapheme clusters via Intl.Segmenter('si', { granularity: 'grapheme' })
 * so dependent vowel signs (ි, ී, ු, ූ, ේ, ෛ, ෝ, ෞ), al-lakuna (්), anusvara (ං), visarga (ඃ),
 * and ZWJ conjuncts (ක්‍ෂ, ශ්‍රී, ්‍ය, ්‍ර) stay attached to their base glyph.
 */
export function segmentSinhalaGraphemes(text: string): string[] {
  if (!text) return [];
  const segmenter = getSinhalaSegmenter();
  if (!segmenter) {
    // Graceful fallback if Intl.Segmenter is ever unavailable
    return Array.from(text);
  }

  const rawSegments: string[] = [];
  for (const { segment } of segmenter.segment(text)) {
    // Extra safety: never leave a trailing ZWJ split from the following Sinhala conjunct consonant
    if (
      rawSegments.length > 0 &&
      rawSegments[rawSegments.length - 1].endsWith(ZWJ)
    ) {
      rawSegments[rawSegments.length - 1] += segment;
    } else {
      rawSegments.push(segment);
    }
  }
  return rawSegments;
}

/**
 * Slices a string cleanly at grapheme-cluster boundaries and returns the intact
 * prefix so the browser's shaping engine shapes the full prefix naturally.
 */
export function sliceSinhalaGraphemes(text: string, count: number): string {
  if (count <= 0) return '';
  const clusters = segmentSinhalaGraphemes(text);
  if (count >= clusters.length) return text;
  return clusters.slice(0, count).join('');
}

/**
 * Returns true if the text contains any Sinhala Unicode character (U+0D80–U+0DFF).
 */
export function containsSinhala(text: string): boolean {
  return SINHALA_CHAR_RE.test(text);
}

/**
 * Classifies a token for the Bilingual Animation System ('si' | 'en' | 'num').
 */
export function detectTokenScript(text: string): 'si' | 'en' | 'num' {
  if (SINHALA_CHAR_RE.test(text)) return 'si';
  const stripped = text.replace(/[\s+\-().,/:]/g, '');
  if (stripped.length > 0 && /^[0-9]+$/.test(stripped)) return 'num';
  return 'en';
}

/**
 * Font-aware vertical padding headroom (top/bottom em ratios) tuned for all 8 bundled
 * local Sinhala fonts so upper vowel signs (ispilla, kombuwa) and lower marks (papilla)
 * never clip against tilted or boxed containers.
 */
export function getSinhalaFontBoxMetrics(fontFamily: string): {
  lineHeight: number;
  padTopEm: number;
  padBottomEm: number;
} {
  switch (fontFamily) {
    case 'Abhaya Libre':
    case 'Noto Serif Sinhala':
      return { lineHeight: 1.42, padTopEm: 0.28, padBottomEm: 0.22 };
    case 'Gemunu Libre':
    case 'Stick No Bills':
      return { lineHeight: 1.38, padTopEm: 0.26, padBottomEm: 0.22 };
    case 'Maname':
    case 'BhuTuka Expanded One':
      return { lineHeight: 1.45, padTopEm: 0.3, padBottomEm: 0.24 };
    case 'Yaldevi':
    case 'Noto Sans Sinhala':
    default:
      return { lineHeight: 1.4, padTopEm: 0.25, padBottomEm: 0.2 };
  }
}

/**
 * Mandatory Sinhala Typography Invariant #2:
 * Detect whether a word is Sinhala, English/Latin, or code-switched mixed.
 */
export function detectWordLanguage(text: string): 'si' | 'en' | 'mixed' {
  const hasSinhala = SINHALA_CHAR_RE.test(text);
  const hasLatin = LATIN_CHAR_RE.test(text);
  if (hasSinhala && hasLatin) return 'mixed';
  if (hasSinhala) return 'si';
  if (hasLatin) return 'en';
  return 'si';
}

export interface LanguageTextRun {
  text: string;
  lang: 'si' | 'en';
}

/**
 * Splits a string into contiguous Sinhala vs English/Latin runs so each run can
 * use its paired font family (sinhalaFont vs englishFont) without glyph fallback jumps.
 * Uses grapheme clusters so Sinhala combining marks stay attached to their base run.
 */
export function splitLanguageRuns(
  text: string,
  uppercaseEnglish = false
): LanguageTextRun[] {
  if (!text) return [];
  const clusters = segmentSinhalaGraphemes(text);
  const runs: LanguageTextRun[] = [];

  for (const cluster of clusters) {
    const isLatin = LATIN_CHAR_RE.test(cluster) && !SINHALA_CHAR_RE.test(cluster);
    const lang: 'si' | 'en' = isLatin ? 'en' : 'si';
    const chunk = lang === 'en' && uppercaseEnglish ? cluster.toUpperCase() : cluster;

    if (runs.length > 0 && runs[runs.length - 1].lang === lang) {
      runs[runs.length - 1].text += chunk;
    } else {
      runs.push({ text: chunk, lang });
    }
  }

  return runs;
}

/**
 * Builds a dual-font CSS font-family stack appropriate for the word's primary language.
 */
export function buildPairedFontFamily(
  lang: 'si' | 'en',
  sinhalaFont: string,
  englishFont: string
): string {
  if (lang === 'en') {
    return `"${englishFont}", "${sinhalaFont}", "Noto Sans Sinhala", sans-serif`;
  }
  return `"${sinhalaFont}", "${englishFont}", "Noto Sans Sinhala", sans-serif`;
}

/**
 * Mandatory Sinhala Typography Invariant #3:
 * Enforce lineHeight >= 1.3 and vertical headroom >= 0.25 * fontSize so tall
 * Sinhala vowels/conjuncts (ඉ, ඊ, උ, ඌ, ළු, ්‍ර) never clip inside boxes or animations.
 */
export function ensureSafeSinhalaLineHeight(lineHeight: number): number {
  return Math.max(1.3, lineHeight);
}

export function getSinhalaVerticalHeadroomPx(fontSizePx: number): number {
  return Math.ceil(fontSizePx * 0.28);
}

/**
 * Determines which words in a line are treated as Key Words.
 * - If any word has `isKeyWord: true` (manual star override), honors those exact selections.
 * - Otherwise deterministically auto-selects the most impactful emphasis word
 *   (longest grapheme cluster count, breaking ties in favor of the later word).
 */
export function resolveKeyWordIds(words: WordToken[]): Set<string> {
  const manual = words.filter((w) => w.isKeyWord);
  if (manual.length > 0) {
    return new Set(manual.map((w) => w.id));
  }
  if (words.length === 0) return new Set();
  if (words.length === 1) return new Set([words[0].id]);

  let bestIdx = words.length - 1;
  let bestScore = -1;

  words.forEach((word, idx) => {
    const clean = word.text.replace(/[^\p{L}\p{N}\u0D80-\u0DFF]/gu, '');
    const graphemeCount = segmentSinhalaGraphemes(clean).length;
    // Slight recency bonus so impactful final/hook words win ties naturally
    const score = graphemeCount + idx * 0.35;
    if (score >= bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });

  return new Set([words[bestIdx].id]);
}
