import type { CaptionLine, WordToken } from '@/types/caption';
import { textToWordTokens } from '@/lib/singlishToSinhala';

/** Format seconds as SRT timecode: HH:MM:SS,mmm */
function toSrtTime(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return (
    String(h).padStart(2, '0') +
    ':' +
    String(m).padStart(2, '0') +
    ':' +
    String(s).padStart(2, '0') +
    ',' +
    String(ms).padStart(3, '0')
  );
}

/** Parse SRT timecode to seconds */
function fromSrtTime(tc: string): number {
  const parts = tc.trim().replace(',', '.').split(':');
  if (parts.length !== 3) return 0;
  const hours = parseFloat(parts[0]) || 0;
  const minutes = parseFloat(parts[1]) || 0;
  const seconds = parseFloat(parts[2]) || 0;
  return hours * 3600 + minutes * 60 + seconds;
}

/** Export CaptionLine[] → .SRT string */
export function linesToSrt(lines: CaptionLine[]): string {
  return lines
    .map((line, idx) => {
      const text = line.words.map((w) => w.text).join(' ');
      return `${idx + 1}\n${toSrtTime(line.startSec)} --> ${toSrtTime(line.endSec)}\n${text}`;
    })
    .join('\n\n');
}

/** Defaults for newly parsed lines */
export interface ParseDefaults {
  preset: CaptionLine['preset'];
  fontFamily: CaptionLine['fontFamily'];
  fontSize: number;
  yOffsetPercent: number;
  textColor: string;
  highlightColor: string;
  strokeColor: string;
}

/** Parse .SRT content → CaptionLine[] */
export function parseSrtToLines(
  srtContent: string,
  defaults: ParseDefaults
): CaptionLine[] {
  const normalized = srtContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized
    .trim()
    .split(/\n\s*\n/)
    .filter((b) => b.trim().length > 0);

  return blocks
    .map((block, idx) => {
      const blockLines = block.trim().split('\n');
      let timeLine = '';
      let textLines: string[] = [];

      if (blockLines.length >= 3 && blockLines[1].includes('-->')) {
        timeLine = blockLines[1];
        textLines = blockLines.slice(2);
      } else if (blockLines.length >= 2 && blockLines[0].includes('-->')) {
        timeLine = blockLines[0];
        textLines = blockLines.slice(1);
      } else {
        return null;
      }

      const [startStr, endStr] = timeLine.split('-->').map((s) => s.trim());
      const startSec = fromSrtTime(startStr || '00:00:00,000');
      const endSec = Math.max(fromSrtTime(endStr || '00:00:01,000'), startSec + 0.1);
      const text = textLines.join(' ').trim();
      const lineId = `srt-${Date.now()}-${idx}`;

      const words: WordToken[] = textToWordTokens(lineId, text, startSec, endSec);

      return {
        id: lineId,
        startSec,
        endSec,
        words,
        ...defaults,
      };
    })
    .filter((line): line is CaptionLine => line !== null && line.words.length > 0);
}
