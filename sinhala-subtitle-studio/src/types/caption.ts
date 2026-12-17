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

/** Full video project state */
export interface VideoProject {
  id: string;
  title: string;
  videoUrl: string;
  durationSec: number;
  fps: number;
  aspectRatio: AspectRatioMode;
  lines: CaptionLine[];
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
