import type { CaptionLine, SinhalaFontFamily, WordToken } from '@/types/caption';
import type {
  AmbientMotion,
  CaptionStylePreset,
  EntryMotion,
} from '@/types/captionStyles';
import { getCaptionPresetById } from '@/data/captionPresets';
import {
  ensureSafeSinhalaLineHeight,
  segmentSinhalaGraphemes,
  sliceSinhalaGraphemes,
} from '@/lib/sinhalaTextUtils';

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function easeOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

export function easeOutQuart(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 4);
}

/** Deterministic spring-overshoot easing matching cubic-bezier(0.34, 1.56, 0.64, 1) */
export function springOvershoot(t: number): number {
  const x = clamp(t, 0, 1);
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/** Returns true if a CSS hex color is perceptually dark (e.g., #0F172A, #1E293B) */
export function isDarkHexColor(color: string | undefined): boolean {
  if (!color || !color.startsWith('#')) return false;
  const clean = color.slice(1);
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (full.length !== 6) return false;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.38;
}

/** Returns the primary accent hex color shown in the inspector's Highlight picker for a preset */
export function getPresetPrimaryHighlightColor(
  preset: CaptionStylePreset
): string {
  const { palette, motion } = preset;
  if (motion.slidingBox && palette.underlineColor?.startsWith('#')) {
    return palette.underlineColor;
  }
  if (
    (motion.slidingBox || motion.entry === 'marker-swipe') &&
    palette.boxColor?.startsWith('#')
  ) {
    return palette.boxColor;
  }
  if (palette.keyWordColor?.startsWith('#')) {
    return palette.keyWordColor;
  }
  if (palette.spokenWordColor?.startsWith('#')) {
    return palette.spokenWordColor;
  }
  return palette.textColor;
}

/** Converts a hex or rgba string safely to rgba with overridden alpha */
export function colorWithAlpha(color: string, alpha: number): string {
  const trimmed = color.trim();
  if (trimmed.startsWith('rgba(')) {
    return trimmed.replace(
      /rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*[\d.]+\s*\)/,
      `rgba($1, $2, $3, ${alpha})`
    );
  }
  if (trimmed.startsWith('rgb(')) {
    return trimmed.replace(
      /rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/,
      `rgba($1, $2, $3, ${alpha})`
    );
  }
  const clean = trimmed.replace('#', '');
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

const VALID_SINHALA_FONTS = new Set<SinhalaFontFamily>([
  'Noto Sans Sinhala',
  'Noto Serif Sinhala',
  'Gemunu Libre',
  'Abhaya Libre',
  'Yaldevi',
  'Stick No Bills',
  'Maname',
  'BhuTuka Expanded One',
]);

/** Converts a CaptionStylePreset into CaptionLine property updates */
export function presetToLineUpdates(
  preset: CaptionStylePreset
): Partial<CaptionLine> {
  const sinhalaFont: SinhalaFontFamily = VALID_SINHALA_FONTS.has(
    preset.typography.sinhalaFont as SinhalaFontFamily
  )
    ? (preset.typography.sinhalaFont as SinhalaFontFamily)
    : 'Noto Sans Sinhala';

  const highlightHex = getPresetPrimaryHighlightColor(preset);
  const strokeHex = preset.palette.strokeColor?.startsWith('#')
    ? preset.palette.strokeColor
    : '#000000';
  const yOffsetPercent = clamp(Math.round(100 - preset.safeArea.yPercent), 4, 86);

  return {
    stylePresetId: preset.id,
    stylePreset: preset,
    timingMode: preset.timingMode,
    fontFamily: sinhalaFont,
    fontSize: preset.typography.baseFontSizePx,
    yOffsetPercent,
    textColor: preset.palette.textColor,
    highlightColor: highlightHex,
    strokeColor: strokeHex,
    strokeWidth: preset.palette.strokeWidthPx ?? 0,
    lineSpacing: ensureSafeSinhalaLineHeight(preset.typography.lineHeight),
    letterSpacing: preset.typography.letterSpacingPx ?? 0,
    shadowEnabled:
      Boolean(preset.palette.shadowColor) ||
      preset.motion.ambient === 'glow' ||
      preset.motion.ambient === 'breathing-glow',
    backgroundColor: preset.palette.boxColor?.startsWith('#')
      ? preset.palette.boxColor
      : '#000000',
    backgroundOpacity: 0,
  };
}

/**
 * Resolves the effective CaptionStylePreset for a line by combining the preset
 * definition with any live overrides edited by the user in StyleInspectorPane.
 */
export function resolveEffectivePreset(
  line: CaptionLine
): CaptionStylePreset | null {
  const base = line.stylePreset ?? getCaptionPresetById(line.stylePresetId);
  if (!base) return null;

  const basePrimaryHighlight = getPresetPrimaryHighlightColor(base);
  const highlightChanged =
    line.highlightColor.toLowerCase() !== basePrimaryHighlight.toLowerCase();

  const palette = { ...base.palette };
  palette.textColor = line.textColor || base.palette.textColor;

  if (line.strokeWidth !== undefined) {
    palette.strokeWidthPx = line.strokeWidth;
  }
  if (line.strokeColor) {
    palette.strokeColor = line.strokeColor;
  }

  if (highlightChanged) {
    if (base.motion.slidingBox && palette.underlineColor) {
      palette.underlineColor = line.highlightColor;
      palette.keyWordColor = line.highlightColor;
    } else if (base.motion.slidingBox || base.motion.entry === 'marker-swipe') {
      palette.boxColor = line.highlightColor;
      delete palette.boxGradient;
    } else {
      palette.keyWordColor = line.highlightColor;
      palette.spokenWordColor = line.highlightColor;
      delete palette.keyWordGradient;
      if (
        base.motion.ambient === 'glow' ||
        base.motion.ambient === 'breathing-glow'
      ) {
        palette.shadowColor = line.highlightColor;
      }
    }
  }

  if (line.shadowEnabled === false) {
    if (
      base.motion.ambient !== 'glow' &&
      base.motion.ambient !== 'breathing-glow'
    ) {
      delete palette.shadowColor;
      palette.shadowBlurPx = 0;
    }
  }

  return {
    ...base,
    timingMode: line.timingMode ?? base.timingMode,
    typography: {
      ...base.typography,
      sinhalaFont: line.fontFamily || base.typography.sinhalaFont,
      baseFontSizePx: line.fontSize || base.typography.baseFontSizePx,
      lineHeight: ensureSafeSinhalaLineHeight(
        line.lineSpacing ?? base.typography.lineHeight
      ),
      letterSpacingPx: line.letterSpacing ?? base.typography.letterSpacingPx ?? 0,
    },
    palette,
  };
}

/** Whether a preset wraps the entire caption line in a container box */
export function hasLineContainerBox(preset: CaptionStylePreset): boolean {
  const { palette, motion, timingMode } = preset;
  if (motion.slidingBox || motion.entry === 'marker-swipe') return false;
  if (palette.boxGradient) return true;
  if (timingMode === 'line' && Boolean(palette.boxColor)) return true;
  return false;
}

/** Whether a preset renders a frosted glass backdrop */
export function isFrostedGlassPreset(preset: CaptionStylePreset): boolean {
  const c = preset.palette.boxColor ?? '';
  return c.startsWith('rgba(') && Boolean(preset.palette.boxBorderColor);
}

/** Whether a preset uses progressive grapheme-cluster typing */
export function isTypingEntry(entry: EntryMotion): boolean {
  return entry === 'typewriter' || entry === 'cursor-reveal';
}

export interface WordAnimationFrameState {
  visible: boolean;
  displayText: string;
  opacity: number;
  scale: number;
  translateX: number;
  translateY: number;
  rotateDeg: number;
  blurPx: number;
  wipeProgress: number; // 0..1 (for 'wipe' clip reveal)
  markerSwipeProgress: number; // 0..1 (for 'marker-swipe' box behind word)
  showCursor: boolean;
  isActive: boolean;
  isSpoken: boolean; // Active or already spoken
  isKeyWord: boolean;
  shineProgress: number; // 0..1 moving specular sheen for chrome/overlay-shine
  glowPulse: number; // multiplier for ambient glow / breathing-glow
  crackleOffsetX: number; // chromatic split horizontal offset in px
  crackleOffsetY: number; // chromatic split vertical offset in px
}

/**
 * Pure deterministic animation state calculator shared by both Remotion DOM
 * preview and HTML5 Canvas 2D MP4 export so every frame matches 1:1.
 */
export function computeWordAnimationState(params: {
  word: WordToken;
  wordIndex: number;
  words: WordToken[];
  lineStartSec: number;
  currentSec: number;
  preset: CaptionStylePreset;
  keyWordIds: Set<string>;
  scale: number;
}): WordAnimationFrameState {
  const {
    word,
    wordIndex,
    words,
    lineStartSec,
    currentSec,
    preset,
    keyWordIds,
    scale,
  } = params;

  const { timingMode, motion, palette } = preset;
  const isKeyWord = keyWordIds.has(word.id);
  const isActive = currentSec >= word.startSec && currentSec < word.endSec;
  const isPast = currentSec >= word.endSec;
  const isSpoken = currentSec >= word.startSec;

  const isLineMode = timingMode === 'line';
  const isSliding = Boolean(motion.slidingBox);
  const isMarker = motion.entry === 'marker-swipe';
  const isTyping = isTypingEntry(motion.entry);
  const isOneWordFocus =
    preset.maxWordsPerLine === 1 && !isLineMode && words.length > 1;

  // In One Word Zoom when a line contains multiple words, focus only the current word
  if (isOneWordFocus) {
    const activeIdx = words.findIndex(
      (w) => currentSec >= w.startSec && currentSec < w.endSec
    );
    const fallbackIdx =
      activeIdx >= 0
        ? activeIdx
        : currentSec < words[0].startSec
          ? 0
          : words.length - 1;
    if (wordIndex !== fallbackIdx) {
      return {
        visible: false,
        displayText: '',
        opacity: 0,
        scale: 0,
        translateX: 0,
        translateY: 0,
        rotateDeg: 0,
        blurPx: 0,
        wipeProgress: 0,
        markerSwipeProgress: 0,
        showCursor: false,
        isActive: false,
        isSpoken: false,
        isKeyWord,
        shineProgress: 0,
        glowPulse: 1,
        crackleOffsetX: 0,
        crackleOffsetY: 0,
      };
    }
  }

  // Determine entry start time & progress
  const entryStartSec = isLineMode
    ? lineStartSec
    : wordIndex === 0
      ? Math.min(word.startSec, lineStartSec)
      : word.startSec;

  const durationSec = Math.max(0.06, motion.durationMs / 1000);
  const elapsedSec = currentSec - entryStartSec;
  const t = clamp(elapsedSec / durationSec, 0, 1);

  // Determine whether upcoming words are hidden before their start time
  const revealOnWordStart =
    !isLineMode && !isSliding && !isMarker && motion.entry !== 'none';

  if (revealOnWordStart && elapsedSec < 0) {
    return {
      visible: false,
      displayText: isTyping ? '' : word.text,
      opacity: 0,
      scale: 0.9,
      translateX: 0,
      translateY: 0,
      rotateDeg: 0,
      blurPx: 0,
      wipeProgress: 0,
      markerSwipeProgress: 0,
      showCursor: false,
      isActive: false,
      isSpoken: false,
      isKeyWord,
      shineProgress: 0,
      glowPulse: 1,
      crackleOffsetX: 0,
      crackleOffsetY: 0,
    };
  }

  // Grapheme-cluster safe typing reveal (Invariant #1)
  let displayText = word.text;
  let showCursor = false;
  if (isTyping) {
    const clusters = segmentSinhalaGraphemes(word.text);
    const wordDurSec = Math.max(word.endSec - word.startSec, durationSec);
    const typeSpan = Math.max(0.08, Math.min(wordDurSec * 0.85, durationSec * 1.4));
    const wordElapsed = Math.max(0, currentSec - entryStartSec);
    const ratio = isPast ? 1 : clamp(wordElapsed / typeSpan, 0, 1);
    const visibleClusters = Math.max(1, Math.ceil(ratio * clusters.length));
    displayText = sliceSinhalaGraphemes(word.text, visibleClusters);

    if (motion.entry === 'cursor-reveal') {
      const nextWordStart = words[wordIndex + 1]?.startSec ?? Infinity;
      const isLatestSpoken =
        isSpoken &&
        (wordIndex === words.length - 1 || currentSec < nextWordStart);
      showCursor = isLatestSpoken;
    }
  }

  // Base tilt for styles with boxTiltDeg when applied at word level
  const wordTiltDeg =
    !hasLineContainerBox(preset) && (isKeyWord || isActive || isMarker)
      ? (palette.boxTiltDeg ?? 0)
      : 0;

  let opacity = 1;
  let animScale = 1;
  const translateX = 0;
  let translateY = 0;
  let rotateDeg = wordTiltDeg;
  let blurPx = 0;
  let wipeProgress = 1;
  let markerSwipeProgress = 0;

  // Apply EntryMotion
  const activeElapsed = Math.max(0, currentSec - word.startSec);
  const activeT = clamp(activeElapsed / durationSec, 0, 1);

  if (isSliding) {
    // All words remain visible while the active word gets crisp entry accent
    if (isActive) {
      if (motion.entry === 'pop') {
        animScale = 1 + 0.07 * springOvershoot(activeT);
      } else if (motion.entry === 'bounce') {
        const p = springOvershoot(activeT);
        translateY = -Math.sin(clamp(activeT, 0, 1) * Math.PI) * 10 * scale;
        animScale = 0.96 + 0.1 * p;
      }
    }
  } else if (isMarker) {
    markerSwipeProgress = isSpoken ? easeOutCubic(activeT) : 0;
    if (isActive) {
      animScale = 1 + 0.04 * easeOutCubic(activeT);
    }
  } else {
    switch (motion.entry) {
      case 'none':
        opacity = isLineMode ? clamp(t * 2, 0, 1) : 1;
        break;
      case 'pop': {
        const p = springOvershoot(t);
        opacity = clamp(t * 2.5, 0, 1);
        animScale = 0.65 + 0.35 * p;
        break;
      }
      case 'rise': {
        const p = easeOutCubic(t);
        opacity = p;
        translateY = (1 - p) * 24 * scale;
        break;
      }
      case 'wipe': {
        const p = easeOutCubic(t);
        opacity = clamp(t * 3, 0, 1);
        wipeProgress = p;
        break;
      }
      case 'tilt': {
        const p = springOvershoot(t);
        opacity = clamp(t * 2.5, 0, 1);
        animScale = 0.8 + 0.2 * p;
        rotateDeg = wordTiltDeg - (1 - p) * 8;
        break;
      }
      case 'slam': {
        const p = easeOutQuart(t);
        opacity = clamp(t * 4, 0, 1);
        animScale = 1.48 - 0.48 * p;
        translateY = -(1 - p) * 20 * scale;
        break;
      }
      case 'bounce': {
        const p = springOvershoot(t);
        opacity = clamp(t * 2.5, 0, 1);
        translateY =
          (1 - p) * 18 * scale -
          Math.sin(clamp(t, 0, 1) * Math.PI) * 10 * scale;
        animScale = 0.86 + 0.14 * p;
        break;
      }
      case 'blur-float': {
        const p = easeOutCubic(t);
        opacity = p;
        blurPx = (1 - p) * 9 * scale;
        translateY = (1 - p) * 14 * scale;
        break;
      }
      case 'typewriter':
      case 'cursor-reveal': {
        opacity = 1;
        break;
      }
    }
  }

  // Ambient motion parameters
  const ambient: AmbientMotion = motion.ambient;
  const glowPulse =
    ambient === 'breathing-glow'
      ? 0.78 + 0.34 * Math.sin(currentSec * 4.8)
      : ambient === 'glow'
        ? isActive || isKeyWord
          ? 1.18
          : 0.85
        : 1;

  const shineProgress =
    ambient === 'chrome-shine' || ambient === 'overlay-shine'
      ? ((currentSec * 0.78 + wordIndex * 0.12) % 1.45) / 1.45
      : 0;

  const crackleIntensity =
    ambient === 'color-split' ? (isActive || isKeyWord ? 1.25 : 0.8) : 0;
  const crackleOffsetX =
    ambient === 'color-split'
      ? (3.2 + Math.sin(currentSec * 26 + wordIndex * 2.3) * 1.3) *
        crackleIntensity *
        scale
      : 0;
  const crackleOffsetY =
    ambient === 'color-split'
      ? Math.cos(currentSec * 21 + wordIndex * 1.7) * 1.1 * crackleIntensity * scale
      : 0;

  return {
    visible: true,
    displayText,
    opacity,
    scale: animScale,
    translateX,
    translateY,
    rotateDeg,
    blurPx,
    wipeProgress,
    markerSwipeProgress,
    showCursor,
    isActive,
    isSpoken,
    isKeyWord,
    shineProgress,
    glowPulse,
    crackleOffsetX,
    crackleOffsetY,
  };
}
