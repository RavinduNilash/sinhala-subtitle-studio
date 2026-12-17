// ─── Caption & Project Types ───────────────────────────────────────

import type { CaptionStylePreset, TimingMode } from './captionStyles';

/** Available animation presets for whole-word/line rendering */
export type AnimationPreset =
  | 'pop'
  | 'karaoke'
  | 'typewriter'
  | 'glow'
  | 'box'
  | 'bounce'
  | 'slideUp'
  | 'wave'
  | 'neonSplit'
  | 'handwritten'
  | 'monoBox'
  | 'editorialSerif';

/** Supported aspect ratios */
export type AspectRatioMode = '9:16' | '4:5' | '16:9';

/** Horizontal text alignment for a caption line */
export type CaptionTextAlign = 'left' | 'center' | 'right';

/** Word arrangement direction inside a single caption line */
export type WordLayoutMode = 'horizontal' | 'vertical';

/**
 * Focused 6-style Bilingual (Sinhala + English) Animation System
 */
export type AnimationStyleId =
  | 'strikethrough_cancel'
  | 'horizontal_wipe_bar'
  | 'pill_highlight'
  | 'speech_bubble'
  | 'slanted_block_stack'
  | 'alternating_kinetic_stack';

export type BlockThemeId =
  | 'kinetic_orange'
  | 'pill_red'
  | 'pill_orange'
  | 'pill_blue'
  | 'pill_purple';

export interface BlockThemeOption {
  id: BlockThemeId;
  label: string;
  group: 'Video 2 Blocks' | 'Video 1 Pills';
  primaryBg: string;
  primaryText: string;
  secondaryBg: string;
  secondaryText: string;
  accentColor: string;
}

export const BLOCK_THEMES: BlockThemeOption[] = [
  {
    id: 'kinetic_orange',
    label: 'Kinetic Orange & White',
    group: 'Video 2 Blocks',
    primaryBg: '#FFFFFF',
    primaryText: '#000000',
    secondaryBg: '#FF4D00',
    secondaryText: '#000000',
    accentColor: '#FF4D00',
  },
  {
    id: 'pill_red',
    label: 'Crimson Red',
    group: 'Video 1 Pills',
    primaryBg: '#E51E2B',
    primaryText: '#FFFFFF',
    secondaryBg: '#FFFFFF',
    secondaryText: '#111111',
    accentColor: '#E51E2B',
  },
  {
    id: 'pill_orange',
    label: 'Vibrant Orange',
    group: 'Video 1 Pills',
    primaryBg: '#FF6B00',
    primaryText: '#FFFFFF',
    secondaryBg: '#FFFFFF',
    secondaryText: '#111111',
    accentColor: '#FF6B00',
  },
  {
    id: 'pill_blue',
    label: 'Royal Blue',
    group: 'Video 1 Pills',
    primaryBg: '#0047FF',
    primaryText: '#FFFFFF',
    secondaryBg: '#FFFFFF',
    secondaryText: '#111111',
    accentColor: '#0047FF',
  },
  {
    id: 'pill_purple',
    label: 'Electric Purple',
    group: 'Video 1 Pills',
    primaryBg: '#7C3AED',
    primaryText: '#FFFFFF',
    secondaryBg: '#FFFFFF',
    secondaryText: '#111111',
    accentColor: '#7C3AED',
  },
];

export interface BilingualAnimationOption {
  id: AnimationStyleId;
  label: string;
  shortLabel: string;
  badge: string;
  description: string;
  defaultLayout: WordLayoutMode;
  defaultTheme: BlockThemeId;
  defaultTiltDeg: number;
}

export const BILINGUAL_ANIMATION_STYLES: BilingualAnimationOption[] = [
  {
    id: 'strikethrough_cancel',
    label: 'Strikethrough Cancel',
    shortLabel: 'Strike Cancel',
    badge: 'V1',
    description: 'Animated cancel bar wipes across a word while pairing with the next word',
    defaultLayout: 'horizontal',
    defaultTheme: 'pill_red',
    defaultTiltDeg: 0,
  },
  {
    id: 'horizontal_wipe_bar',
    label: 'Horizontal Wipe Bar',
    shortLabel: 'Wipe Bar',
    badge: 'V1',
    description: 'Smooth left-to-right pill banner wipe reveal for CTAs and key lines',
    defaultLayout: 'horizontal',
    defaultTheme: 'pill_orange',
    defaultTiltDeg: 0,
  },
  {
    id: 'pill_highlight',
    label: 'Pill Highlight Pop',
    shortLabel: 'Pill Pop',
    badge: 'V1',
    description: 'Rounded vibrant pill scales behind active/key words with crisp pop',
    defaultLayout: 'horizontal',
    defaultTheme: 'pill_red',
    defaultTiltDeg: 0,
  },
  {
    id: 'speech_bubble',
    label: 'Speech Bubble Callout',
    shortLabel: 'Speech Bubble',
    badge: 'V1',
    description: 'Rounded callout pill with directional pointer arrow and lift pop',
    defaultLayout: 'horizontal',
    defaultTheme: 'pill_blue',
    defaultTiltDeg: 0,
  },
  {
    id: 'slanted_block_stack',
    label: 'Slanted Block Stack',
    shortLabel: 'Slanted Stack',
    badge: 'V2',
    description: 'Tilted dual-tone white & orange strips with staggered wipe-in and reverse exit',
    defaultLayout: 'vertical',
    defaultTheme: 'kinetic_orange',
    defaultTiltDeg: -2,
  },
  {
    id: 'alternating_kinetic_stack',
    label: 'Alternating Kinetic Stack',
    shortLabel: 'Kinetic Stack',
    badge: 'V2',
    description: 'Beat-synced punchy stacked blocks with optional lower-third accent banner',
    defaultLayout: 'vertical',
    defaultTheme: 'kinetic_orange',
    defaultTiltDeg: -1.5,
  },
];

/** Structured bilingual cue & token types matching specification */
export interface SubtitleToken {
  id: string;
  text: string;
  lang: 'si' | 'en' | 'num';
  startTime: number;
  endTime: number;
  animation: AnimationStyleId;
  bgColor?: string;
  textColor?: string;
  tiltAngle?: number;
  stackOrder?: number;
  isKeyword?: boolean;
  strikethrough?: boolean;
  calloutDirection?: 'top' | 'bottom';
}

export interface SubtitleCue {
  id: string;
  startTime: number;
  endTime: number;
  tokens: SubtitleToken[];
}

/** Bundled local Sinhala font families */
export type SinhalaFontFamily =
  | 'Noto Sans Sinhala'
  | 'Noto Serif Sinhala'
  | 'Gemunu Libre'
  | 'Abhaya Libre'
  | 'Yaldevi'
  | 'Stick No Bills'
  | 'Maname'
  | 'BhuTuka Expanded One';

export interface SinhalaFontOption {
  family: SinhalaFontFamily;
  label: string;
  tag: string;
}

export const SINHALA_FONTS: SinhalaFontOption[] = [
  { family: 'Noto Sans Sinhala', label: 'Noto Sans Sinhala', tag: 'Clean Sans' },
  { family: 'Gemunu Libre', label: 'Gemunu Libre', tag: 'Bold Display' },
  { family: 'Abhaya Libre', label: 'Abhaya Libre', tag: 'Classic Serif' },
  { family: 'Noto Serif Sinhala', label: 'Noto Serif Sinhala', tag: 'Editorial' },
  { family: 'Yaldevi', label: 'Yaldevi', tag: 'Modern Geo' },
  { family: 'Stick No Bills', label: 'Stick No Bills', tag: 'Poster Stencil' },
  { family: 'Maname', label: 'Maname', tag: 'Artistic' },
  { family: 'BhuTuka Expanded One', label: 'BhuTuka Expanded', tag: 'Wide Impact' },
];

export interface AnimationPresetOption {
  id: AnimationPreset;
  label: string;
  description: string;
}

export const ANIMATION_PRESETS: AnimationPresetOption[] = [
  { id: 'pop', label: 'Pop', description: 'Spring pop per word' },
  { id: 'karaoke', label: 'Karaoke', description: 'Sweeping color highlight' },
  { id: 'box', label: 'Word Pill', description: 'Viral active word pill box' },
  { id: 'bounce', label: 'Bounce', description: 'Active word jumps up' },
  { id: 'glow', label: 'Neon Glow', description: 'Radiant glow pulse' },
  { id: 'slideUp', label: 'Slide Up', description: 'Cinematic glide reveal' },
  { id: 'typewriter', label: 'Typewriter', description: 'Word reveal with cursor' },
  { id: 'wave', label: 'Wave', description: 'Smooth rhythmic ripple' },
  {
    id: 'neonSplit',
    label: 'Neon Split',
    description: 'White lead line + giant slanted neon glow accent',
  },
  {
    id: 'handwritten',
    label: 'Handwritten',
    description: 'Airy slanted handwritten script captions',
  },
  {
    id: 'monoBox',
    label: 'Mono Label',
    description: 'Sharp solid editorial box with tracked mono text',
  },
  {
    id: 'editorialSerif',
    label: 'Editorial Serif',
    description: 'Classic serif paired with italic accent tier',
  },
];

/** Optional per-word full style override inside a single caption line */
export interface WordStyleOverride {
  /** Override legacy animation / Studio Template preset for this word */
  preset?: AnimationPreset;
  /** Override Capify-inspired Caption Style Gallery preset ID for this word */
  stylePresetId?: string;
  /** Override embedded CaptionStylePreset (for gallery & saved looks) */
  stylePreset?: CaptionStylePreset;
  /** Override 6-style Bilingual Kinetic Animation for this word */
  bilingualAnimation?: AnimationStyleId;
  /** Override block/pill color theme for this word */
  blockTheme?: BlockThemeId;
  /** Override speech bubble pointer direction for this word */
  calloutDirection?: 'top' | 'bottom';
  /** Override lower-third accent banner variant for this word */
  lowerThirdBanner?: boolean;
  /** Override timing mode for this word */
  timingMode?: TimingMode;

  /** Override Sinhala/display font family for this specific word */
  fontFamily?: SinhalaFontFamily;
  /** Override absolute font size in px for this specific word */
  fontSize?: number;
  /** Relative font size multiplier for this word (0.6 – 1.8, default 1.0) */
  fontSizeScale?: number;
  /** Override text fill color (hex) */
  textColor?: string;
  /** Override highlight / accent color (hex) */
  highlightColor?: string;
  /** Optional pill/box background color behind this specific word (hex) */
  bgColor?: string;
  /** Optional box background opacity (0–1) */
  backgroundOpacity?: number;
  /** Optional pill/box corner radius in px (default 12) */
  bgRadiusPx?: number;
  /** Override font weight */
  fontWeight?: 400 | 700 | 900;
  /** Italic override */
  italic?: boolean;
  /** Tilt / rotation angle in degrees (-12 to +12) */
  tiltAngle?: number;
  /** Override outline/stroke color */
  strokeColor?: string;
  /** Override outline/stroke thickness in px */
  strokeWidth?: number;
  /** Override drop shadow enabled toggle */
  shadowEnabled?: boolean;
  /** Override letter spacing in px */
  letterSpacing?: number;
  /** Optional strikethrough decoration */
  strikethrough?: boolean;
}

/** A single word with its timing window (never split mid-character) */
export interface WordToken {
  id: string;
  text: string;
  startSec: number;
  endSec: number;
  /** Manual star override to emphasize this word as a Key Word */
  isKeyWord?: boolean;
  /** Optional detected/overridden language for dual-font pairing */
  language?: 'si' | 'en' | 'mixed';
  /** Optional animated strikethrough cancel bar toggle on this word */
  strikethrough?: boolean;
  /** Optional per-word override background color */
  bgColor?: string;
  /** Optional per-word override text color */
  textColor?: string;
  /** Optional per-word tilt angle in degrees */
  tiltAngle?: number;
  /** Optional stack stagger index */
  stackOrder?: number;
  /** Optional speech bubble pointer tail direction */
  calloutDirection?: 'top' | 'bottom';
  /** Optional rich per-word style override (font, size, color, pill box, weight, italic, tilt) */
  style?: WordStyleOverride;
}

/** One subtitle line containing whole-word tokens */
export interface CaptionLine {
  id: string;
  startSec: number;
  endSec: number;
  words: WordToken[];
  preset: AnimationPreset;
  /** Optional Capify-inspired Sinhala-safe style preset ID (overrides legacy preset renderer) */
  stylePresetId?: string;
  /** Optional embedded resolved preset (for custom saved looks & JSON portability) */
  stylePreset?: CaptionStylePreset;
  /** Optional 6-style Bilingual (Sinhala + English) Animation System preset ID */
  bilingualAnimation?: AnimationStyleId;
  /** Optional word arrangement direction inside this caption line ('horizontal' | 'vertical') */
  wordLayout?: WordLayoutMode;
  /** Optional block/pill color theme for bilingual animation styles */
  blockTheme?: BlockThemeId;
  /** Optional tilt angle (-4 to +4 deg) for slanted & kinetic block styles */
  tiltAngle?: number;
  /** Optional Sinhala Unicode guard (enforces zero letter-spacing, no uppercase, extra pilla padding) */
  sinhalaGuard?: boolean;
  /** Optional line-level strikethrough toggle (applies cancel bar to active/all words) */
  strikethroughEnabled?: boolean;
  /** Optional speech bubble pointer direction ('top' | 'bottom') */
  calloutDirection?: 'top' | 'bottom';
  /** Optional lower-third banner variant for alternating_kinetic_stack */
  lowerThirdBanner?: boolean;
  /** Optional timing mode override ('word' | 'line') */
  timingMode?: TimingMode;
  fontFamily: SinhalaFontFamily;
  fontSize: number;
  yOffsetPercent: number;
  textColor: string;
  highlightColor: string;
  strokeColor: string;
  /** Optional stroke thickness in px (default: 2) */
  strokeWidth?: number;
  /** Optional caption backdrop color (default: '#000000') */
  backgroundColor?: string;
  /** Optional caption backdrop opacity 0–1 (default: 0) */
  backgroundOpacity?: number;
  /** Optional drop shadow toggle (default: true) */
  shadowEnabled?: boolean;
  /** Optional horizontal alignment (default: 'center') */
  textAlign?: CaptionTextAlign;
  /** Optional horizontal spacing between words in em (default: 0.35) */
  wordSpacing?: number;
  /** Optional letter spacing in px (default: 0) */
  letterSpacing?: number;
  /** Optional line spacing multiplier for wrapped lines (default: 1.25) */
  lineSpacing?: number;
  /** Optional AI Depth Caption effect — places text behind the foreground person/subject (default: false) */
  depthEffect?: boolean;
  /** Optional foreground mask sensitivity threshold 0.2–0.8 (default: 0.45) */
  depthThreshold?: number;
}

/** Style-only subset of CaptionLine for templates & bulk apply */
export type CaptionStyleConfig = Pick<
  CaptionLine,
  | 'preset'
  | 'stylePresetId'
  | 'stylePreset'
  | 'bilingualAnimation'
  | 'wordLayout'
  | 'blockTheme'
  | 'tiltAngle'
  | 'sinhalaGuard'
  | 'strikethroughEnabled'
  | 'calloutDirection'
  | 'lowerThirdBanner'
  | 'timingMode'
  | 'fontFamily'
  | 'fontSize'
  | 'yOffsetPercent'
  | 'textColor'
  | 'highlightColor'
  | 'strokeColor'
  | 'strokeWidth'
  | 'backgroundColor'
  | 'backgroundOpacity'
  | 'shadowEnabled'
  | 'textAlign'
  | 'wordSpacing'
  | 'letterSpacing'
  | 'lineSpacing'
  | 'depthEffect'
  | 'depthThreshold'
>;

/** A single trimmed time window where the bottom color fade is active */
export interface BottomFadeRange {
  id: string;
  startSec: number;
  endSec: number;
}

/** Bottom-up color fading scrim behind captions (like a soft shadow or white mist) */
export interface BottomFadeConfig {
  enabled: boolean;
  /** Hex color of the bottom fade (e.g. '#FFFFFF' mist or '#000000' shadow) */
  color: string;
  /** Height rising from the bottom edge of the video (20–80%) */
  heightPercent: number;
  /** Peak opacity at the bottom edge (0.15–1.0) */
  opacity: number;
  /**
   * Optional trimmed time ranges where the fade appears.
   * When omitted or empty, the fade covers the entire video duration.
   */
  ranges?: BottomFadeRange[];
  /** Smooth fade-in/out duration at segment edges in seconds (default: 0.25) */
  transitionSec?: number;
}

export const DEFAULT_BOTTOM_FADE: BottomFadeConfig = {
  enabled: false,
  color: '#FFFFFF',
  heightPercent: 50,
  opacity: 0.92,
  transitionSec: 0.25,
};

/**
 * Pure deterministic alpha calculator for Bottom Color Fade shared 1:1 by
 * Remotion live preview and HTML5 Canvas 2D MP4 export.
 */
export function computeBottomFadeAlpha(
  bottomFade: BottomFadeConfig | undefined,
  currentSec: number
): number {
  if (!bottomFade?.enabled) return 0;
  const peak = Math.max(0, Math.min(1, bottomFade.opacity));
  const ranges = bottomFade.ranges;
  if (!ranges || ranges.length === 0) {
    return peak;
  }

  const edgeSec = Math.max(0, bottomFade.transitionSec ?? 0.25);
  let bestFactor = 0;

  for (const range of ranges) {
    const start = Math.min(range.startSec, range.endSec);
    const end = Math.max(range.startSec, range.endSec);
    if (currentSec < start || currentSec > end) continue;
    const len = end - start;
    if (len <= 0.001) continue;

    if (edgeSec <= 0.001) {
      bestFactor = 1;
      break;
    }

    const effectiveEdge = Math.min(edgeSec, len * 0.5);
    const inT = Math.min(1, (currentSec - start) / effectiveEdge);
    const outT = Math.min(1, (end - currentSec) / effectiveEdge);
    // Smoothstep ease so fade glides in and out gently
    const smooth = (t: number) => t * t * (3 - 2 * t);
    const factor = Math.min(smooth(inT), smooth(outT));
    if (factor > bestFactor) bestFactor = factor;
  }

  return peak * bestFactor;
}

export const BOTTOM_FADE_SWATCHES: Array<{ label: string; color: string }> = [
  { label: 'White Mist', color: '#FFFFFF' },
  { label: 'Dark Shadow', color: '#000000' },
  { label: 'Warm Cream', color: '#FAF6F0' },
  { label: 'Deep Navy', color: '#0B1120' },
  { label: 'Soft Rose', color: '#FFE4E6' },
];

/** Full video project state */
export interface VideoProject {
  id: string;
  title: string;
  videoUrl: string;
  durationSec: number;
  fps: number;
  aspectRatio: AspectRatioMode;
  lines: CaptionLine[];
  /** Optional bottom-up color fade overlay behind captions */
  bottomFade?: BottomFadeConfig;
}

/** Pixel dimensions for each aspect ratio */
export const ASPECT_DIMENSIONS: Record<
  AspectRatioMode,
  { width: number; height: number }
> = {
  '9:16': { width: 1080, height: 1920 },
  '4:5': { width: 1080, height: 1350 },
  '16:9': { width: 1920, height: 1080 },
};
