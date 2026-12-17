import type { CaptionLine, WordToken } from '@/types/caption';

export type CaptionSplitLevel = 1 | 2 | 3 | 5 | 8;

export interface SplitLevelOption {
  maxWords: CaptionSplitLevel;
  shortLabel: string;
  label: string;
  description: string;
}

export const CAPTION_SPLIT_LEVELS: SplitLevelOption[] = [
  {
    maxWords: 1,
    shortLabel: '1',
    label: '1 Word',
    description: '1 word at a time (ultra-fast reels)',
  },
  {
    maxWords: 2,
    shortLabel: '2',
    label: '2 Words',
    description: '2 words per line (punchy hooks)',
  },
  {
    maxWords: 3,
    shortLabel: '3',
    label: '3 Words',
    description: '3 words per line (balanced reels)',
  },
  {
    maxWords: 5,
    shortLabel: '5',
    label: '5 Words',
    description: '5 words per line (standard promo)',
  },
  {
    maxWords: 8,
    shortLabel: '8',
    label: '8 Words',
    description: 'Up to 8 words (widescreen / cinema)',
  },
];

interface FlatWordEntry {
  word: WordToken;
  sourceLine: CaptionLine;
}

/**
 * Re-separates existing subtitle lines into chunks of at most `maxWords` whole words.
 * - Strictly operates on whole `WordToken`s (never splits Sinhala words mid-character).
 * - Respects natural speech pauses (>= 0.45s gap) so separate sentences stay separate.
 * - Preserves each line's styling (font, animation preset, colors, spacing, etc.).
 */
export function regroupCaptionLines(
  lines: CaptionLine[],
  maxWords: number,
  pauseThresholdSec = 0.45
): CaptionLine[] {
  const safeMax = Math.max(1, Math.floor(maxWords));
  if (lines.length === 0) return [];

  // Flatten all whole words in chronological order while remembering source style
  const entries: FlatWordEntry[] = [];
  for (const line of lines) {
    for (const word of line.words) {
      if (word.text.trim().length > 0) {
        entries.push({ word, sourceLine: line });
      }
    }
  }

  if (entries.length === 0) return [];
  entries.sort((a, b) => a.word.startSec - b.word.startSec);

  // Split into natural speech segments separated by silence pauses
  const segments: FlatWordEntry[][] = [];
  let currentSegment: FlatWordEntry[] = [entries[0]];

  for (let i = 1; i < entries.length; i++) {
    const prev = entries[i - 1];
    const curr = entries[i];
    const gap = curr.word.startSec - prev.word.endSec;

    if (gap >= pauseThresholdSec) {
      segments.push(currentSegment);
      currentSegment = [curr];
    } else {
      currentSegment.push(curr);
    }
  }
  segments.push(currentSegment);

  // Chunk each speech segment cleanly into groups of at most `safeMax` words
  const timestamp = Date.now();
  const output: CaptionLine[] = [];

  for (const segment of segments) {
    for (let i = 0; i < segment.length; i += safeMax) {
      const chunk = segment.slice(i, i + safeMax);
      const firstStyle = chunk[0].sourceLine;
      const lineId = `line-${timestamp}-${output.length}`;

      const startSec = Number(chunk[0].word.startSec.toFixed(2));
      const rawEndSec = chunk[chunk.length - 1].word.endSec;
      const endSec = Number(Math.max(rawEndSec, startSec + 0.1).toFixed(2));

      const words: WordToken[] = chunk.map((entry, idx) => ({
        id: `${lineId}-w${idx}`,
        text: entry.word.text,
        startSec: entry.word.startSec,
        endSec: Math.max(entry.word.endSec, entry.word.startSec + 0.05),
        ...(entry.word.isKeyWord ? { isKeyWord: true } : {}),
        ...(entry.word.strikethrough ? { strikethrough: true } : {}),
        ...(entry.word.language ? { language: entry.word.language } : {}),
      }));

      output.push({
        id: lineId,
        startSec,
        endSec,
        words,
        preset: firstStyle.preset,
        stylePresetId: firstStyle.stylePresetId,
        stylePreset: firstStyle.stylePreset,
        bilingualAnimation: firstStyle.bilingualAnimation,
        wordLayout: firstStyle.wordLayout,
        blockTheme: firstStyle.blockTheme,
        tiltAngle: firstStyle.tiltAngle,
        sinhalaGuard: firstStyle.sinhalaGuard,
        strikethroughEnabled: firstStyle.strikethroughEnabled,
        calloutDirection: firstStyle.calloutDirection,
        lowerThirdBanner: firstStyle.lowerThirdBanner,
        timingMode: firstStyle.timingMode,
        fontFamily: firstStyle.fontFamily,
        fontSize: firstStyle.fontSize,
        yOffsetPercent: firstStyle.yOffsetPercent,
        textColor: firstStyle.textColor,
        highlightColor: firstStyle.highlightColor,
        strokeColor: firstStyle.strokeColor,
        strokeWidth: firstStyle.strokeWidth,
        backgroundColor: firstStyle.backgroundColor,
        backgroundOpacity: firstStyle.backgroundOpacity,
        shadowEnabled: firstStyle.shadowEnabled,
        textAlign: firstStyle.textAlign,
        wordSpacing: firstStyle.wordSpacing,
        letterSpacing: firstStyle.letterSpacing,
        lineSpacing: firstStyle.lineSpacing,
        depthEffect: firstStyle.depthEffect,
        depthThreshold: firstStyle.depthThreshold,
      });
    }
  }

  return output;
}
