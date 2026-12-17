import {
  BILINGUAL_ANIMATION_STYLES,
  BLOCK_THEMES,
  type AnimationPreset,
  type AnimationStyleId,
  type AspectRatioMode,
  type BlockThemeId,
  type BottomFadeConfig,
  type CaptionLine,
  type CaptionTextAlign,
  type SinhalaFontFamily,
  type WordLayoutMode,
  type WordStyleOverride,
  type WordToken,
} from '@/types/caption';
import type { CaptionStylePreset, TimingMode } from '@/types/captionStyles';
import { getCaptionPresetById } from '@/data/captionPresets';
import { textToWordTokens } from '@/lib/singlishToSinhala';

export interface JsonImportResult {
  lines: CaptionLine[];
  title?: string;
  aspectRatio?: AspectRatioMode;
  fps?: number;
  durationSec?: number;
  bottomFade?: BottomFadeConfig;
}

const VALID_PRESETS = new Set<AnimationPreset>([
  'pop',
  'karaoke',
  'typewriter',
  'glow',
  'box',
  'bounce',
  'slideUp',
  'wave',
  'neonSplit',
  'handwritten',
  'monoBox',
  'editorialSerif',
]);

const VALID_FONTS = new Set<SinhalaFontFamily>([
  'Noto Sans Sinhala',
  'Noto Serif Sinhala',
  'Gemunu Libre',
  'Abhaya Libre',
  'Yaldevi',
  'Stick No Bills',
  'Maname',
  'BhuTuka Expanded One',
]);

const VALID_ASPECTS = new Set<AspectRatioMode>(['9:16', '4:5', '16:9']);
const VALID_ALIGNS = new Set<CaptionTextAlign>(['left', 'center', 'right']);
const VALID_BILINGUAL_STYLES = new Set<AnimationStyleId>(
  BILINGUAL_ANIMATION_STYLES.map((s) => s.id)
);
const VALID_BLOCK_THEMES = new Set<BlockThemeId>(BLOCK_THEMES.map((t) => t.id));

function parseTimecodeToSec(value: unknown, isMilliseconds = false): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return isMilliseconds ? value / 1000 : value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;

    // Numeric string
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = parseFloat(trimmed);
      return Number.isFinite(n) ? (isMilliseconds ? n / 1000 : n) : null;
    }

    // Timecode string: HH:MM:SS,mmm or MM:SS.mmm
    const parts = trimmed.replace(',', '.').split(':');
    if (parts.length === 3) {
      const h = parseFloat(parts[0]);
      const m = parseFloat(parts[1]);
      const s = parseFloat(parts[2]);
      if ([h, m, s].every(Number.isFinite)) return h * 3600 + m * 60 + s;
    } else if (parts.length === 2) {
      const m = parseFloat(parts[0]);
      const s = parseFloat(parts[1]);
      if ([m, s].every(Number.isFinite)) return m * 60 + s;
    }
  }
  return null;
}

function extractStartEndSec(
  obj: Record<string, unknown>,
  fallbackStart: number
): { startSec: number; endSec: number } {
  let startSec: number | null = null;
  let endSec: number | null = null;

  // 1. Millisecond fields
  const sMs = obj.startMs ?? obj.start_ms ?? obj.startTimeMs;
  const eMs = obj.endMs ?? obj.end_ms ?? obj.endTimeMs;
  if (sMs !== undefined) startSec = parseTimecodeToSec(sMs, true);
  if (eMs !== undefined) endSec = parseTimecodeToSec(eMs, true);

  // 2. Second / timecode fields
  if (startSec === null) {
    const sRaw =
      obj.startSec ?? obj.start_sec ?? obj.start ?? obj.startTime ?? obj.from;
    if (sRaw !== undefined) startSec = parseTimecodeToSec(sRaw, false);
  }
  if (endSec === null) {
    const eRaw =
      obj.endSec ?? obj.end_sec ?? obj.end ?? obj.endTime ?? obj.to;
    if (eRaw !== undefined) endSec = parseTimecodeToSec(eRaw, false);
  }

  // 3. Tuple timestamp [start, end] (HuggingFace / Whisper format)
  if (
    (startSec === null || endSec === null) &&
    Array.isArray(obj.timestamp) &&
    obj.timestamp.length >= 2
  ) {
    if (startSec === null) startSec = parseTimecodeToSec(obj.timestamp[0], false);
    if (endSec === null) endSec = parseTimecodeToSec(obj.timestamp[1], false);
  }

  // 4. Optional duration fallback
  if (startSec !== null && endSec === null) {
    const durMs = obj.durationMs ?? obj.duration_ms;
    const durSec = obj.durationSec ?? obj.duration_sec ?? obj.duration;
    if (durMs !== undefined) {
      const d = parseTimecodeToSec(durMs, true);
      if (d !== null && d > 0) endSec = startSec + d;
    } else if (durSec !== undefined) {
      const d = parseTimecodeToSec(durSec, false);
      if (d !== null && d > 0) endSec = startSec + d;
    }
  }

  const safeStart = Math.max(0, startSec ?? fallbackStart);
  const safeEnd = Math.max(safeStart + 0.15, endSec ?? safeStart + 2.0);
  return {
    startSec: Number(safeStart.toFixed(3)),
    endSec: Number(safeEnd.toFixed(3)),
  };
}

function parseWordsArray(
  rawWords: unknown[],
  lineId: string,
  lineStartSec: number,
  lineEndSec: number
): WordToken[] {
  const tokens: WordToken[] = [];
  const total = rawWords.length;
  const span = Math.max(0.15, lineEndSec - lineStartSec);

  rawWords.forEach((entry, idx) => {
    const defaultStart = lineStartSec + (idx / Math.max(1, total)) * span;
    const defaultEnd = lineStartSec + ((idx + 1) / Math.max(1, total)) * span;

    if (typeof entry === 'string') {
      const trimmed = entry.trim();
      if (!trimmed) return;
      tokens.push({
        id: `${lineId}-w${idx}`,
        text: trimmed,
        startSec: Number(defaultStart.toFixed(3)),
        endSec: Number(Math.max(defaultEnd, defaultStart + 0.05).toFixed(3)),
      });
      return;
    }

    if (!entry || typeof entry !== 'object') return;
    const rec = entry as Record<string, unknown>;
    const rawText = rec.text ?? rec.word ?? rec.value ?? rec.label;
    if (typeof rawText !== 'string' || !rawText.trim()) return;

    const hasExplicitTiming =
      rec.startSec !== undefined ||
      rec.start_sec !== undefined ||
      rec.startMs !== undefined ||
      rec.start_ms !== undefined ||
      rec.start !== undefined ||
      rec.startTime !== undefined;

    const timing = hasExplicitTiming
      ? extractStartEndSec(rec, defaultStart)
      : {
          startSec: Number(defaultStart.toFixed(3)),
          endSec: Number(Math.max(defaultEnd, defaultStart + 0.05).toFixed(3)),
        };

    const token: WordToken = {
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id : `${lineId}-w${idx}`,
      text: rawText.trim(),
      startSec: timing.startSec,
      endSec: timing.endSec,
    };

    if (rec.isKeyWord === true || rec.isKeyword === true || rec.keyWord === true) {
      token.isKeyWord = true;
    }
    if (rec.strikethrough === true) {
      token.strikethrough = true;
    }
    if (typeof rec.bgColor === 'string' && rec.bgColor.trim()) {
      token.bgColor = rec.bgColor.trim();
    }
    if (typeof rec.textColor === 'string' && rec.textColor.trim()) {
      token.textColor = rec.textColor.trim();
    }
    if (typeof rec.tiltAngle === 'number' && Number.isFinite(rec.tiltAngle)) {
      token.tiltAngle = rec.tiltAngle;
    }
    if (rec.calloutDirection === 'top' || rec.calloutDirection === 'bottom') {
      token.calloutDirection = rec.calloutDirection;
    }
    if (rec.language === 'si' || rec.language === 'en' || rec.language === 'mixed') {
      token.language = rec.language;
    } else if (rec.lang === 'si' || rec.lang === 'en') {
      token.language = rec.lang;
    }
    if (rec.style && typeof rec.style === 'object') {
      const st = rec.style as Record<string, unknown>;
      const parsedStyle: WordStyleOverride = {};
      if (
        typeof st.preset === 'string' &&
        VALID_PRESETS.has(st.preset as AnimationPreset)
      ) {
        parsedStyle.preset = st.preset as AnimationPreset;
      }
      if (typeof st.stylePresetId === 'string' && st.stylePresetId.trim()) {
        parsedStyle.stylePresetId = st.stylePresetId.trim();
        const foundPreset = getCaptionPresetById(parsedStyle.stylePresetId);
        if (foundPreset) parsedStyle.stylePreset = foundPreset;
      }
      if (st.stylePreset && typeof st.stylePreset === 'object') {
        parsedStyle.stylePreset = st.stylePreset as CaptionStylePreset;
      }
      if (
        typeof st.bilingualAnimation === 'string' &&
        VALID_BILINGUAL_STYLES.has(st.bilingualAnimation as AnimationStyleId)
      ) {
        parsedStyle.bilingualAnimation = st.bilingualAnimation as AnimationStyleId;
      }
      if (
        typeof st.blockTheme === 'string' &&
        VALID_BLOCK_THEMES.has(st.blockTheme as BlockThemeId)
      ) {
        parsedStyle.blockTheme = st.blockTheme as BlockThemeId;
      }
      if (st.calloutDirection === 'top' || st.calloutDirection === 'bottom') {
        parsedStyle.calloutDirection = st.calloutDirection;
      }
      if (typeof st.lowerThirdBanner === 'boolean') {
        parsedStyle.lowerThirdBanner = st.lowerThirdBanner;
      }
      if (st.timingMode === 'word' || st.timingMode === 'line') {
        parsedStyle.timingMode = st.timingMode;
      }
      if (
        typeof st.fontFamily === 'string' &&
        VALID_FONTS.has(st.fontFamily as SinhalaFontFamily)
      ) {
        parsedStyle.fontFamily = st.fontFamily as SinhalaFontFamily;
      }
      if (typeof st.fontSize === 'number' && Number.isFinite(st.fontSize)) {
        parsedStyle.fontSize = st.fontSize;
      }
      if (typeof st.fontSizeScale === 'number' && Number.isFinite(st.fontSizeScale)) {
        parsedStyle.fontSizeScale = st.fontSizeScale;
      }
      if (typeof st.textColor === 'string' && st.textColor.trim()) {
        parsedStyle.textColor = st.textColor.trim();
      }
      if (typeof st.highlightColor === 'string' && st.highlightColor.trim()) {
        parsedStyle.highlightColor = st.highlightColor.trim();
      }
      if (typeof st.bgColor === 'string' && st.bgColor.trim()) {
        parsedStyle.bgColor = st.bgColor.trim();
      }
      if (
        typeof st.backgroundOpacity === 'number' &&
        Number.isFinite(st.backgroundOpacity)
      ) {
        parsedStyle.backgroundOpacity = st.backgroundOpacity;
      }
      if (typeof st.bgRadiusPx === 'number' && Number.isFinite(st.bgRadiusPx)) {
        parsedStyle.bgRadiusPx = st.bgRadiusPx;
      }
      if (st.fontWeight === 400 || st.fontWeight === 700 || st.fontWeight === 900) {
        parsedStyle.fontWeight = st.fontWeight;
      }
      if (typeof st.italic === 'boolean') {
        parsedStyle.italic = st.italic;
      }
      if (typeof st.tiltAngle === 'number' && Number.isFinite(st.tiltAngle)) {
        parsedStyle.tiltAngle = st.tiltAngle;
      }
      if (typeof st.strokeColor === 'string' && st.strokeColor.trim()) {
        parsedStyle.strokeColor = st.strokeColor.trim();
      }
      if (typeof st.strokeWidth === 'number' && Number.isFinite(st.strokeWidth)) {
        parsedStyle.strokeWidth = st.strokeWidth;
      }
      if (typeof st.shadowEnabled === 'boolean') {
        parsedStyle.shadowEnabled = st.shadowEnabled;
      }
      if (typeof st.letterSpacing === 'number' && Number.isFinite(st.letterSpacing)) {
        parsedStyle.letterSpacing = st.letterSpacing;
      }
      if (typeof st.strikethrough === 'boolean') {
        parsedStyle.strikethrough = st.strikethrough;
      }
      if (Object.keys(parsedStyle).length > 0) {
        token.style = parsedStyle;
      }
    }
    tokens.push(token);
  });

  return tokens;
}

function asString(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.trim() ? v.trim() : fallback;
}

function asNumber(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/**
 * Parses a JSON caption file into normalized `CaptionLine[]`.
 * Supports:
 *  - Full Sinhala Subtitle Studio project JSON (`{ lines: [...] }`)
 *  - Arrays of caption lines (`[{ startSec/start/startMs, endSec/end/endMs, text | words }]`)
 *  - Whisper / Gemini / generic wrapper objects (`{ captions | subtitles | segments | chunks: [...] }`)
 */
export function parseJsonToCaptionLines(jsonText: string): JsonImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON file. Please check the JSON syntax.');
  }

  let rawList: unknown[] | null = null;
  let title: string | undefined;
  let aspectRatio: AspectRatioMode | undefined;
  let fps: number | undefined;
  let durationSec: number | undefined;
  let bottomFade: BottomFadeConfig | undefined;

  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const root = parsed as Record<string, unknown>;
    if (typeof root.title === 'string' && root.title.trim()) {
      title = root.title.trim();
    }
    if (
      typeof root.aspectRatio === 'string' &&
      VALID_ASPECTS.has(root.aspectRatio as AspectRatioMode)
    ) {
      aspectRatio = root.aspectRatio as AspectRatioMode;
    }
    if (typeof root.fps === 'number' && root.fps >= 15 && root.fps <= 60) {
      fps = root.fps;
    }
    if (typeof root.durationSec === 'number' && root.durationSec > 0) {
      durationSec = root.durationSec;
    }
    if (root.bottomFade && typeof root.bottomFade === 'object') {
      const bf = root.bottomFade as Record<string, unknown>;
      const rawRanges = Array.isArray(bf.ranges)
        ? bf.ranges
            .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
            .map((r, rIdx) => ({
              id: asString(r.id, `fade-import-${rIdx}`),
              startSec: Math.max(0, asNumber(r.startSec, 0)),
              endSec: Math.max(0.2, asNumber(r.endSec, 2)),
            }))
        : undefined;
      bottomFade = {
        enabled: Boolean(bf.enabled),
        color: asString(bf.color, '#FFFFFF'),
        heightPercent: asNumber(bf.heightPercent, 50),
        opacity: asNumber(bf.opacity, 0.92),
        ...(rawRanges && rawRanges.length > 0 ? { ranges: rawRanges } : {}),
        ...(typeof bf.transitionSec === 'number' && Number.isFinite(bf.transitionSec)
          ? { transitionSec: Math.max(0, bf.transitionSec) }
          : {}),
      };
    }

    const candidateList =
      root.lines ?? root.captions ?? root.subtitles ?? root.segments ?? root.chunks;
    if (Array.isArray(candidateList)) {
      rawList = candidateList;
    }
  }

  if (!rawList || rawList.length === 0) {
    throw new Error(
      'No caption entries found in JSON. Expected an array or an object with "lines", "captions", "subtitles", or "segments".'
    );
  }

  const stamp = Date.now();
  const lines: CaptionLine[] = [];
  let cursorSec = 0;

  rawList.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const rec = item as Record<string, unknown>;
    const lineId =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `json-${stamp}-${idx}`;

    const { startSec, endSec } = extractStartEndSec(rec, cursorSec);

    let words: WordToken[] = [];
    const rawWordsField = Array.isArray(rec.words)
      ? rec.words
      : Array.isArray(rec.tokens)
        ? rec.tokens
        : null;
    if (rawWordsField && rawWordsField.length > 0) {
      words = parseWordsArray(rawWordsField, lineId, startSec, endSec);
    } else {
      const textVal = rec.text ?? rec.caption ?? rec.content ?? rec.line;
      if (typeof textVal === 'string' && textVal.trim()) {
        words = textToWordTokens(lineId, textVal.trim(), startSec, endSec);
      }
    }

    if (words.length === 0) return;

    // Derive final line bounds from words if explicit start/end were omitted
    const lineStart = Math.min(startSec, words[0].startSec);
    const lineEnd = Math.max(endSec, words[words.length - 1].endSec);
    cursorSec = lineEnd;

    const preset: AnimationPreset =
      typeof rec.preset === 'string' && VALID_PRESETS.has(rec.preset as AnimationPreset)
        ? (rec.preset as AnimationPreset)
        : 'pop';

    const fontFamily: SinhalaFontFamily =
      typeof rec.fontFamily === 'string' &&
      VALID_FONTS.has(rec.fontFamily as SinhalaFontFamily)
        ? (rec.fontFamily as SinhalaFontFamily)
        : 'Noto Sans Sinhala';

    const stylePresetId =
      typeof rec.stylePresetId === 'string' && rec.stylePresetId.trim()
        ? rec.stylePresetId.trim()
        : undefined;

    const embeddedStylePreset =
      rec.stylePreset && typeof rec.stylePreset === 'object'
        ? (rec.stylePreset as CaptionStylePreset)
        : stylePresetId
          ? getCaptionPresetById(stylePresetId)
          : undefined;

    const timingMode: TimingMode | undefined =
      rec.timingMode === 'word' || rec.timingMode === 'line'
        ? rec.timingMode
        : undefined;

    const textAlign: CaptionTextAlign | undefined =
      typeof rec.textAlign === 'string' &&
      VALID_ALIGNS.has(rec.textAlign as CaptionTextAlign)
        ? (rec.textAlign as CaptionTextAlign)
        : 'center';

    const wordLayout: WordLayoutMode | undefined =
      rec.wordLayout === 'horizontal' || rec.wordLayout === 'vertical'
        ? rec.wordLayout
        : undefined;

    const firstTokenAnim =
      Array.isArray(rec.tokens) &&
      rec.tokens[0] &&
      typeof rec.tokens[0] === 'object'
        ? (rec.tokens[0] as Record<string, unknown>).animation
        : undefined;
    const rawBilingualAnim = rec.bilingualAnimation ?? firstTokenAnim;
    const bilingualAnimation: AnimationStyleId | undefined =
      typeof rawBilingualAnim === 'string' &&
      VALID_BILINGUAL_STYLES.has(rawBilingualAnim as AnimationStyleId)
        ? (rawBilingualAnim as AnimationStyleId)
        : undefined;

    const blockTheme: BlockThemeId | undefined =
      typeof rec.blockTheme === 'string' &&
      VALID_BLOCK_THEMES.has(rec.blockTheme as BlockThemeId)
        ? (rec.blockTheme as BlockThemeId)
        : undefined;

    lines.push({
      id: lineId,
      startSec: Number(lineStart.toFixed(3)),
      endSec: Number(lineEnd.toFixed(3)),
      words,
      preset,
      ...(stylePresetId ? { stylePresetId } : {}),
      ...(embeddedStylePreset ? { stylePreset: embeddedStylePreset } : {}),
      ...(bilingualAnimation ? { bilingualAnimation } : {}),
      ...(wordLayout ? { wordLayout } : {}),
      ...(blockTheme ? { blockTheme } : {}),
      ...(typeof rec.tiltAngle === 'number' && Number.isFinite(rec.tiltAngle)
        ? { tiltAngle: rec.tiltAngle }
        : {}),
      ...(typeof rec.sinhalaGuard === 'boolean'
        ? { sinhalaGuard: rec.sinhalaGuard }
        : {}),
      ...(typeof rec.strikethroughEnabled === 'boolean'
        ? { strikethroughEnabled: rec.strikethroughEnabled }
        : {}),
      ...(rec.calloutDirection === 'top' || rec.calloutDirection === 'bottom'
        ? { calloutDirection: rec.calloutDirection }
        : {}),
      ...(typeof rec.lowerThirdBanner === 'boolean'
        ? { lowerThirdBanner: rec.lowerThirdBanner }
        : {}),
      ...(timingMode ? { timingMode } : {}),
      fontFamily,
      fontSize: asNumber(rec.fontSize, 60),
      yOffsetPercent: asNumber(rec.yOffsetPercent, 18),
      textColor: asString(rec.textColor, '#FFFFFF'),
      highlightColor: asString(rec.highlightColor, '#FFD93D'),
      strokeColor: asString(rec.strokeColor, '#000000'),
      strokeWidth: asNumber(rec.strokeWidth, 2),
      backgroundColor: asString(rec.backgroundColor, '#000000'),
      backgroundOpacity: asNumber(rec.backgroundOpacity, 0),
      shadowEnabled:
        typeof rec.shadowEnabled === 'boolean' ? rec.shadowEnabled : true,
      textAlign,
      wordSpacing: asNumber(rec.wordSpacing, 0.35),
      letterSpacing: asNumber(rec.letterSpacing, 0),
      lineSpacing: asNumber(rec.lineSpacing, 1.3),
      depthEffect:
        typeof rec.depthEffect === 'boolean'
          ? rec.depthEffect
          : typeof rec.behindPerson === 'boolean'
            ? rec.behindPerson
            : false,
      depthThreshold: asNumber(rec.depthThreshold, 0.45),
    });
  });

  if (lines.length === 0) {
    throw new Error(
      'No valid caption lines with text or words were found in this JSON file.'
    );
  }

  return { lines, title, aspectRatio, fps, durationSec, bottomFade };
}
