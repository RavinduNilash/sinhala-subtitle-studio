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
