import dns from 'node:dns';
import { NextRequest, NextResponse } from 'next/server';
import type { CaptionLine, WordToken } from '@/types/caption';
import { textToWordTokens } from '@/lib/singlishToSinhala';
import { regroupCaptionLines } from '@/lib/captionChunker';

// Prefer IPv4 to avoid macOS/ISP IPv6 connect timeouts in Node undici fetch
try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // Ignore if unsupported in current runtime
}

export const maxDuration = 120;

interface WhisperWord {
  word: string;
  start: number;
  end: number;
}

interface WhisperResponse {
  text: string;
  words?: WhisperWord[];
}

interface GeminiTranscriptLine {
  startSec: number;
  endSec: number;
  text: string;
}

interface GeminiTranscriptPayload {
  lines?: GeminiTranscriptLine[];
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

/** Group Whisper words into readable lines of ~4 words each */
function groupWordsIntoLines(
  whisperWords: WhisperWord[],
  wordsPerLine = 4
): CaptionLine[] {
  const lines: CaptionLine[] = [];
  for (let i = 0; i < whisperWords.length; i += wordsPerLine) {
    const chunk = whisperWords.slice(i, i + wordsPerLine);
    const lineId = `auto-${Date.now()}-${lines.length}`;
    const words: WordToken[] = chunk.map((w, idx) => ({
      id: `${lineId}-w${idx}`,
      text: w.word.trim(),
      startSec: w.start,
      endSec: w.end,
    }));

    lines.push({
      id: lineId,
      startSec: chunk[0].start,
      endSec: chunk[chunk.length - 1].end,
      words,
      preset: 'karaoke',
      fontFamily: 'Noto Sans Sinhala',
      fontSize: 60,
      yOffsetPercent: 15,
      textColor: '#FFFFFF',
      highlightColor: '#FFD93D',
      strokeColor: '#000000',
    });
  }
  return lines;
}

/** Convert Gemini's structured transcript segments into CaptionLine[] */
function buildCaptionLinesFromGemini(
  rawLines: GeminiTranscriptLine[],
  maxDurationSec?: number
): CaptionLine[] {
  const timestamp = Date.now();
  const result: CaptionLine[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const item = rawLines[i];
    const cleanText = (item.text || '').replace(/\s+/g, ' ').trim();
    if (!cleanText) continue;

    let startSec = Number(item.startSec);
    let endSec = Number(item.endSec);

    if (!Number.isFinite(startSec) || startSec < 0) {
      startSec = result.length > 0 ? result[result.length - 1].endSec : 0;
    }
    if (!Number.isFinite(endSec) || endSec <= startSec) {
      endSec = startSec + 2.0;
    }
    if (maxDurationSec && Number.isFinite(maxDurationSec) && maxDurationSec > 0) {
      startSec = Math.min(startSec, Math.max(0, maxDurationSec - 0.2));
      endSec = Math.min(endSec, maxDurationSec);
      if (endSec <= startSec) {
        endSec = startSec + 0.2;
      }
    }

    const lineId = `gemini-${timestamp}-${result.length}`;
    const words = textToWordTokens(lineId, cleanText, startSec, endSec);
    if (words.length === 0) continue;

    result.push({
      id: lineId,
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
      words,
      preset: 'pop',
      fontFamily: 'Noto Sans Sinhala',
      fontSize: 60,
      yOffsetPercent: 15,
      textColor: '#FFFFFF',
      highlightColor: '#FFD93D',
      strokeColor: '#000000',
    });
  }

  return result;
}

/** Extract JSON text cleanly even if wrapped in markdown fences */
function parseGeminiJson(rawText: string): GeminiTranscriptPayload {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as GeminiTranscriptPayload;
}

/** Transcribe audio/video in Sinhala using the Google Gemini API */
async function transcribeWithGemini(
  file: Blob,
  apiKey: string,
  durationSec?: number,
  maxWordsPerLine = 3
): Promise<{ lines: CaptionLine[]; modelUsed: string }> {
  const buffer = Buffer.from(await file.arrayBuffer());
  const base64Audio = buffer.toString('base64');
  const mimeType = file.type || 'audio/wav';

  const durationHint =
    durationSec && Number.isFinite(durationSec) && durationSec > 0
      ? `The total media duration is ${durationSec.toFixed(2)} seconds. Keep all timestamps within 0 to ${durationSec.toFixed(2)} seconds.`
      : '';

  const wordRangeHint =
    maxWordsPerLine === 1
      ? 'Split the transcript into ultra-short subtitle lines of strictly 1 word per line, ideal for fast vertical reels.'
      : `Split the transcript into crisp subtitle lines of at most ${maxWordsPerLine} words per line, ideal for social media reels and promo videos.`;

  const prompt = [
    'Listen carefully to the audio and transcribe all spoken speech into accurate, natural Sinhala Unicode script (සිංහල).',
    'If the speaker uses English brand names, numbers, or common English words, keep those specific brand names or numbers natural and readable.',
    wordRangeHint,
    'Never split a Sinhala word mid-word.',
    'Provide accurate startSec and endSec timestamps (in decimal seconds) synchronized closely with when each phrase is spoken.',
    'Do not hallucinate speech during music-only or silent sections. If there is no speech at all, return {"lines": []}.',
    durationHint,
    'Return ONLY valid JSON with shape: {"lines": [{"startSec": 0.5, "endSec": 2.3, "text": "ඔබේ සිහිනය අපි හදනවා"}]}.',
  ]
    .filter(Boolean)
    .join(' ');

  const configuredModel = process.env.GEMINI_MODEL?.trim();
  const candidateModels = configuredModel
    ? [configuredModel]
    : [
        'gemini-3.1-flash-lite',
        'gemini-3-flash-preview',
        'gemini-2.5-flash-lite',
      ];

  const requestBody = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Audio,
            },
          },
          { text: prompt },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          lines: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                startSec: { type: 'NUMBER' },
                endSec: { type: 'NUMBER' },
                text: { type: 'STRING' },
              },
              required: ['startSec', 'endSec', 'text'],
            },
          },
        },
        required: ['lines'],
      },
    },
  };

  let lastError = 'Gemini API request failed.';

  for (const model of candidateModels) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(requestBody),
    });

    if (res.status === 404) {
      lastError = `Model ${model} unavailable (404).`;
      continue;
    }

    const data = (await res.json()) as GeminiApiResponse;

    if (!res.ok) {
      const errMsg = data.error?.message || `HTTP ${res.status}`;
      throw new Error(`Gemini API error (${model}): ${errMsg}`);
    }

    const rawText =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim() ?? '';

    if (!rawText) {
      throw new Error('Gemini returned an empty transcription response.');
    }

    const parsed = parseGeminiJson(rawText);
    const rawLines = buildCaptionLinesFromGemini(parsed.lines ?? [], durationSec);
    // Guarantee every line obeys the selected maxWordsPerLine limit (whole words only)
    const lines = regroupCaptionLines(rawLines, maxWordsPerLine);
    return { lines, modelUsed: model };
  }

  throw new Error(lastError);
}

/** Fallback transcription using OpenAI Whisper */
async function transcribeWithOpenAI(
  file: Blob,
  apiKey: string,
  maxWordsPerLine = 3
): Promise<CaptionLine[]> {
  const whisperForm = new FormData();
  whisperForm.append('file', file);
  whisperForm.append('model', 'whisper-1');
  whisperForm.append('language', 'si');
  whisperForm.append('response_format', 'verbose_json');
  whisperForm.append('timestamp_granularities[]', 'word');

  const whisperRes = await fetch(
    'https://api.openai.com/v1/audio/transcriptions',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: whisperForm,
    }
  );

  if (!whisperRes.ok) {
    const errText = await whisperRes.text();
    throw new Error(`Whisper API error: ${errText}`);
  }

  const whisperData = (await whisperRes.json()) as WhisperResponse;

  if (whisperData.words && whisperData.words.length > 0) {
    return groupWordsIntoLines(whisperData.words, maxWordsPerLine);
  }

  const fallbackWords = (whisperData.text || '')
    .split(/\s+/)
    .filter((w: string) => w.length > 0);
  if (fallbackWords.length === 0) return [];

  const duration = fallbackWords.length * 0.6;
  const wordDur = duration / fallbackWords.length;

  return [
    {
      id: `whisper-${Date.now()}-0`,
      startSec: 0,
      endSec: duration,
      words: fallbackWords.map((w: string, i: number) => ({
        id: `whisper-0-w${i}`,
        text: w,
        startSec: i * wordDur,
        endSec: (i + 1) * wordDur,
      })),
      preset: 'karaoke',
      fontFamily: 'Noto Sans Sinhala',
      fontSize: 60,
      yOffsetPercent: 15,
      textColor: '#FFFFFF',
      highlightColor: '#FFD93D',
      strokeColor: '#000000',
    },
  ];
}

export async function POST(request: NextRequest) {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openAiKey = process.env.OPENAI_API_KEY?.trim();

  // Graceful fallback when neither API key is configured
  if (!geminiKey && !openAiKey) {
    const fallbackLine: CaptionLine = {
      id: `fallback-${Date.now()}`,
      startSec: 0,
      endSec: 3,
      words: [
        { id: 'fallback-0-w0', text: 'ස්වයංක්\u200Dරීය', startSec: 0, endSec: 0.75 },
        { id: 'fallback-0-w1', text: 'උපසිරැසි', startSec: 0.75, endSec: 1.5 },
        { id: 'fallback-0-w2', text: 'සාම්පල', startSec: 1.5, endSec: 2.25 },
        { id: 'fallback-0-w3', text: 'පෙළ', startSec: 2.25, endSec: 3 },
      ],
      preset: 'karaoke',
      fontFamily: 'Noto Sans Sinhala',
      fontSize: 60,
      yOffsetPercent: 15,
      textColor: '#FFFFFF',
      highlightColor: '#FFD93D',
      strokeColor: '#000000',
    };

    return NextResponse.json(
      {
        lines: [fallbackLine],
        warning:
          'GEMINI_API_KEY and OPENAI_API_KEY are not set — returning a starter Sinhala caption line.',
      },
      { status: 200 }
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get('file');
    const durationRaw = formData.get('durationSec');
    const durationSec =
      typeof durationRaw === 'string' && durationRaw.length > 0
        ? parseFloat(durationRaw)
        : undefined;
    const maxWordsRaw = formData.get('maxWordsPerLine');
    const parsedMaxWords =
      typeof maxWordsRaw === 'string' && maxWordsRaw.length > 0
        ? parseInt(maxWordsRaw, 10)
        : 3;
    const maxWordsPerLine =
      Number.isFinite(parsedMaxWords) && parsedMaxWords >= 1 && parsedMaxWords <= 12
        ? parsedMaxWords
        : 3;

    if (!file || !(file instanceof Blob)) {
      return NextResponse.json(
        { error: 'No audio or video file provided.' },
        { status: 400 }
      );
    }

    if (geminiKey) {
      const { lines, modelUsed } = await transcribeWithGemini(
        file,
        geminiKey,
        durationSec,
        maxWordsPerLine
      );
      return NextResponse.json({
        lines,
        provider: 'gemini',
        model: modelUsed,
        warning:
          lines.length === 0
            ? 'No spoken speech was detected in this video.'
            : undefined,
      });
    }

    const lines = await transcribeWithOpenAI(file, openAiKey!, maxWordsPerLine);
    return NextResponse.json({
      lines,
      provider: 'openai',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json(
      { error: `Transcription failed: ${message}` },
      { status: 500 }
    );
  }
}
