export type StyleFamily =
  | 'Trending'
  | 'Clean'
  | 'Bold'
  | 'Motion'
  | 'Cinematic'
  | 'Glow'
  | 'Social';

export const STYLE_FAMILIES: StyleFamily[] = [
  'Trending',
  'Clean',
  'Bold',
  'Motion',
  'Cinematic',
  'Glow',
  'Social',
];

export type TimingMode = 'word' | 'line';

export type EntryMotion =
  | 'none'
  | 'pop'
  | 'rise'
  | 'wipe'
  | 'tilt'
  | 'slam'
  | 'bounce'
  | 'blur-float'
  | 'typewriter'
  | 'marker-swipe'
  | 'cursor-reveal';

export type AmbientMotion =
  | 'none'
  | 'glow'
  | 'breathing-glow'
  | 'chrome-shine'
  | 'overlay-shine'
  | 'color-split'
  | '3d-extrude';

export interface CaptionWord {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  isKeyWord?: boolean; // Manual star override or auto-selected key word
  language?: 'si' | 'en' | 'mixed';
}

export interface StyledCaptionLine {
  id: string;
  layerIndex?: number; // Supports stacked layers (1..5, e.g., main + translation)
  startMs: number;
  endMs: number;
  words: CaptionWord[];
  customStyleOverride?: Partial<CaptionStylePreset>;
  behindPerson?: boolean; // Toggle for text-behind-person layer effect
}

export interface CaptionStylePreset {
  id: string;
  name: string;
  family: StyleFamily;
  timingMode: TimingMode;
  maxWordsPerLine: number; // Recommended default: 2 to 5 words
  typography: {
    sinhalaFont: string;
    englishFont: string;
    baseFontSizePx: number; // At 1080px width reference
    keyWordScale: number; // e.g. 1.0 to 1.4
    fontWeight: number;
    lineHeight: number;
    letterSpacingPx?: number;
    italic?: boolean;
    uppercaseEnglish?: boolean;
  };
  palette: {
    textColor: string;
    textGradient?: [string, string] | [string, string, string];
    spokenWordColor?: string;
    keyWordColor?: string;
    keyWordGradient?:
      | [string, string]
      | [string, string, string]
      | [string, string, string, string];
    strokeColor?: string;
    strokeWidthPx?: number;
    shadowColor?: string;
    shadowBlurPx?: number;
    shadowOffsetXPx?: number;
    shadowOffsetYPx?: number;
    boxColor?: string;
    boxGradient?: [string, string];
    boxBorderColor?: string;
    boxBorderWidthPx?: number;
    boxRadiusPx?: number;
    boxPaddingXPx?: number;
    boxPaddingYPx?: number;
    boxTiltDeg?: number;
    accentLineColor?: string;
    underlineColor?: string;
    underlineHeightPx?: number;
  };
  motion: {
    entry: EntryMotion;
    durationMs: number;
    easing: string;
    ambient: AmbientMotion;
    slidingBox?: boolean;
  };
  safeArea: {
    xPercent: number; // Default 50
    yPercent: number; // Default 72
    maxWidthPercent: number; // Default 78
  };
}

export interface SavedCustomLook {
  id: string;
  name: string;
  createdAt: number;
  preset: CaptionStylePreset;
}
