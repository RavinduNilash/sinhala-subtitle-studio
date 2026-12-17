import type { CaptionLine, WordToken } from '@/types/caption';

export type CaptionSplitLevel = 1 | 2 | 3 | 4 | 5 | 8;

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
    maxWords: 4,
    shortLabel: '4',
    label: '4 Words',
    description: '4 words per line (medium promo)',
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
        ...(entry.word.style ? { style: entry.word.style } : {}),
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

function rebuildLineBounds(line: CaptionLine, words: WordToken[]): CaptionLine {
  const startSec = Number((words[0]?.startSec ?? line.startSec).toFixed(2));
  const rawEnd = words[words.length - 1]?.endSec ?? line.endSec;
  const endSec = Number(Math.max(rawEnd, startSec + 0.1).toFixed(2));
  return {
    ...line,
    startSec,
    endSec,
    words: words.map((w, idx) => ({
      ...w,
      id: `${line.id}-w${idx}`,
    })),
  };
}

/**
 * Changes the word count ONLY for the currently selected caption line(s):
 * - Single line selected:
 *   - Decreasing word count keeps the first `targetWords` whole words on that line
 *     and places the overflow words into a new line right after it (other lines untouched).
 *   - Increasing word count pulls only the needed whole words from the immediately
 *     following line(s) (trimming or removing emptied donor lines; preceding & unrelated lines untouched).
 * - Multiple subset lines selected:
 *   - Regroups ONLY contiguous runs of selected lines to `targetWords` words per line,
 *     leaving all unselected lines completely untouched.
 * - All lines (or no lines) selected:
 *   - Regroups all lines cleanly using `regroupCaptionLines`.
 */
export function resizeCaptionLinesForSelection(
  lines: CaptionLine[],
  selectedLineIds: string[],
  targetWords: number
): { lines: CaptionLine[]; nextSelectedIds: string[] } {
  const safeTarget = Math.max(1, Math.floor(targetWords));
  if (lines.length === 0) {
    return { lines, nextSelectedIds: [] };
  }

  const selectedSet = new Set(
    selectedLineIds.filter((id) => lines.some((l) => l.id === id))
  );

  // Case 1: All lines or no lines selected -> apply globally across the project
  if (selectedSet.size === 0 || selectedSet.size >= lines.length) {
    const regrouped = regroupCaptionLines(lines, safeTarget);
    return {
      lines: regrouped,
      nextSelectedIds:
        selectedSet.size >= lines.length
          ? regrouped.map((l) => l.id)
          : regrouped[0]
            ? [regrouped[0].id]
            : [],
    };
  }

  // Case 2: Exactly ONE line selected -> resize ONLY that single line
  if (selectedSet.size === 1) {
    const targetId = Array.from(selectedSet)[0];
    const targetIdx = lines.findIndex((l) => l.id === targetId);
    if (targetIdx < 0) return { lines, nextSelectedIds: selectedLineIds };

    const targetLine = lines[targetIdx];
    const currWords = targetLine.words;

    if (currWords.length === safeTarget) {
      return { lines, nextSelectedIds: [targetLine.id] };
    }

    // 2a. Shrinking: keep `safeTarget` words in targetLine, move overflow to a dedicated
    // remainder line right after it (merging into an existing overflow of this same line
    // so stepping 4 -> 3 -> 2 doesn't fragment into single-word lines, while never touching other lines).
    if (currWords.length > safeTarget) {
      const keptWords = currWords.slice(0, safeTarget);
      const overflowWords = currWords.slice(safeTarget);
      const updatedTarget = rebuildLineBounds(targetLine, keptWords);
      const overflowLineId = `${targetLine.id}-overflow`;
      const nextLine = lines[targetIdx + 1];

      if (nextLine && nextLine.id === overflowLineId) {
        const mergedOverflow = rebuildLineBounds(nextLine, [
          ...overflowWords,
          ...nextLine.words,
        ]);
        const nextLines = [
          ...lines.slice(0, targetIdx),
          updatedTarget,
          mergedOverflow,
          ...lines.slice(targetIdx + 2),
        ];
        return { lines: nextLines, nextSelectedIds: [updatedTarget.id] };
      }

      const overflowLine = rebuildLineBounds(
        { ...targetLine, id: overflowLineId },
        overflowWords
      );

      const nextLines = [
        ...lines.slice(0, targetIdx),
        updatedTarget,
        overflowLine,
        ...lines.slice(targetIdx + 1),
      ];
      return { lines: nextLines, nextSelectedIds: [updatedTarget.id] };
    }

    // 2b. Growing: pull only the needed whole words from immediately following line(s)
    const combinedWords: WordToken[] = [...currWords];
    let needed = safeTarget - combinedWords.length;
    let cursor = targetIdx + 1;
    const trailingDonorLines: CaptionLine[] = [];

    while (needed > 0 && cursor < lines.length) {
      const donor = lines[cursor];
      if (donor.words.length <= needed) {
        combinedWords.push(...donor.words);
        needed -= donor.words.length;
        cursor += 1;
      } else {
        const taken = donor.words.slice(0, needed);
        const remaining = donor.words.slice(needed);
        combinedWords.push(...taken);
        trailingDonorLines.push(rebuildLineBounds(donor, remaining));
        needed = 0;
        cursor += 1;
      }
    }

    const updatedTarget = rebuildLineBounds(targetLine, combinedWords);
    const nextLines = [
      ...lines.slice(0, targetIdx),
      updatedTarget,
      ...trailingDonorLines,
      ...lines.slice(cursor),
    ];
    return { lines: nextLines, nextSelectedIds: [updatedTarget.id] };
  }

  // Case 3: Subset of multiple lines selected -> regroup only selected runs in place
  const nextLines: CaptionLine[] = [];
  const nextSelectedIds: string[] = [];
  let i = 0;

  while (i < lines.length) {
    if (!selectedSet.has(lines[i].id)) {
      nextLines.push(lines[i]);
      i += 1;
      continue;
    }

    const run: CaptionLine[] = [];
    while (i < lines.length && selectedSet.has(lines[i].id)) {
      run.push(lines[i]);
      i += 1;
    }

    const regroupedRun = regroupCaptionLines(run, safeTarget);
    for (const rLine of regroupedRun) {
      nextLines.push(rLine);
      nextSelectedIds.push(rLine.id);
    }
  }

  return { lines: nextLines, nextSelectedIds };
}
