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

interface SpeechRegionHint {
  startSec: number;
  endSec: number;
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

/**
 * Convert Gemini's structured transcript segments into tightly synchronized CaptionLine[]:
 * - Proportionally rescales if timestamps linearly drifted past the chunk duration / last speech
 * - Snaps starts/ends that fall in dead silence to real VAD speech onset/offset boundaries
 * - Eliminates overlaps so active line lookup never delays the next caption
 * - Applies exact `chunkOffsetSec` for multi-chunk long videos
 */
function buildCaptionLinesFromGemini(
  rawLines: GeminiTranscriptLine[],
  chunkDurationSec?: number,
  chunkOffsetSec = 0,
  speechRegions: SpeechRegionHint[] = []
): CaptionLine[] {
  const cleaned: Array<{ startSec: number; endSec: number; text: string }> = [];

  for (let i = 0; i < rawLines.length; i++) {
    const item = rawLines[i];
    const cleanText = (item.text || '').replace(/\s+/g, ' ').trim();
    if (!cleanText) continue;

    let startSec = Number(item.startSec);
    let endSec = Number(item.endSec);

    if (!Number.isFinite(startSec) || startSec < 0) {
      startSec = cleaned.length > 0 ? cleaned[cleaned.length - 1].endSec : 0;
    }
    if (!Number.isFinite(endSec) || endSec <= startSec) {
      endSec = startSec + 1.4;
    }
    cleaned.push({ startSec, endSec, text: cleanText });
  }

  if (cleaned.length === 0) return [];

  // Sort chronologically
  cleaned.sort((a, b) => a.startSec - b.startSec);

  // 1. Correct cumulative linear drift inside the chunk when timestamps overshoot real audio bounds
  const validRegions = speechRegions.filter(
    (r) =>
      Number.isFinite(r.startSec) &&
      Number.isFinite(r.endSec) &&
      r.endSec > r.startSec
  );

  const firstSpeechStart =
    validRegions.length > 0 ? validRegions[0].startSec : 0;
  const lastSpeechEnd =
    validRegions.length > 0
      ? validRegions[validRegions.length - 1].endSec
      : chunkDurationSec ?? 0;

  const modelFirstStart = cleaned[0].startSec;
  const modelLastEnd = cleaned[cleaned.length - 1].endSec;

  if (
    chunkDurationSec &&
    Number.isFinite(chunkDurationSec) &&
    chunkDurationSec > 0 &&
    modelLastEnd > chunkDurationSec + 0.35
  ) {
    // Proportionally fit drifted timestamps into [firstSpeechStart, targetEnd]
    const targetEnd =
      lastSpeechEnd > firstSpeechStart + 0.5
        ? Math.min(chunkDurationSec, lastSpeechEnd + 0.1)
        : chunkDurationSec;
    const modelSpan = Math.max(0.5, modelLastEnd - modelFirstStart);
    const targetStart = Math.min(modelFirstStart, firstSpeechStart);
    const targetSpan = Math.max(0.5, targetEnd - targetStart);
    const ratio = targetSpan / modelSpan;

    for (const item of cleaned) {
      item.startSec = targetStart + (item.startSec - modelFirstStart) * ratio;
      item.endSec = targetStart + (item.endSec - modelFirstStart) * ratio;
    }
  } else if (
    validRegions.length > 0 &&
    modelFirstStart < firstSpeechStart - 0.65 &&
    modelLastEnd < lastSpeechEnd - 0.5
  ) {
    // Model started too early (ignored intro silence) — shift cleanly to true speech onset
    const shift = firstSpeechStart - modelFirstStart;
    for (const item of cleaned) {
      item.startSec += shift;
      item.endSec += shift;
    }
  }

  // 2. VAD onset/offset snapping: if a line starts inside silence, snap to nearby real speech onset
  if (validRegions.length > 0) {
    const isInsideSpeech = (t: number) =>
      validRegions.some((r) => t >= r.startSec - 0.08 && t <= r.endSec + 0.08);

    for (const item of cleaned) {
      if (!isInsideSpeech(item.startSec)) {
        // Find closest speech region onset within ±1.0s
        let bestOnset: number | null = null;
        let bestDist = 1.0;
        for (const r of validRegions) {
          const d = Math.abs(r.startSec - item.startSec);
          if (d < bestDist) {
            bestDist = d;
            bestOnset = Math.max(0, r.startSec - 0.03);
          }
        }
        if (bestOnset !== null) {
          const origDur = Math.max(0.25, item.endSec - item.startSec);
          item.startSec = bestOnset;
          if (item.endSec <= item.startSec + 0.15) {
            item.endSec = item.startSec + origDur;
          }
        }
      }
    }
  }

  // 3. Clamp to chunk duration and eliminate all overlaps between consecutive lines
  for (let i = 0; i < cleaned.length; i++) {
    const cur = cleaned[i];
    if (chunkDurationSec && Number.isFinite(chunkDurationSec) && chunkDurationSec > 0) {
      cur.startSec = Math.max(0, Math.min(cur.startSec, Math.max(0, chunkDurationSec - 0.15)));
      cur.endSec = Math.max(cur.startSec + 0.15, Math.min(cur.endSec, chunkDurationSec));
    } else {
      cur.startSec = Math.max(0, cur.startSec);
      cur.endSec = Math.max(cur.startSec + 0.15, cur.endSec);
    }

    if (i > 0) {
      const prev = cleaned[i - 1];
      if (cur.startSec < prev.endSec) {
        // Split overlap smoothly so neither caption hides the other
        const mid = (prev.endSec + cur.startSec) / 2;
        if (mid > prev.startSec + 0.15 && cur.endSec > mid + 0.15) {
          prev.endSec = mid;
          cur.startSec = mid;
        } else {
          prev.endSec = Math.max(prev.startSec + 0.12, cur.startSec);
          cur.startSec = prev.endSec;
          if (cur.endSec <= cur.startSec + 0.12) {
            cur.endSec = cur.startSec + 0.18;
          }
        }
      }
    }
  }

  // 4. Build final CaptionLine[] shifted by exact chunkOffsetSec
  const timestamp = Date.now();
  const result: CaptionLine[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const item = cleaned[i];
    const absStart = Number((item.startSec + chunkOffsetSec).toFixed(3));
    const absEnd = Number((item.endSec + chunkOffsetSec).toFixed(3));
    const lineId = `gemini-${timestamp}-${Math.round(chunkOffsetSec * 10)}-${result.length}`;
    const words = textToWordTokens(lineId, item.text, absStart, absEnd);
    if (words.length === 0) continue;

    result.push({
      id: lineId,
      startSec: Number(absStart.toFixed(2)),
      endSec: Number(absEnd.toFixed(2)),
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

/** Transcribe an audio clip (or silence-aligned chunk) in Sinhala using the Google Gemini API */
async function transcribeWithGemini(
  file: Blob,
  apiKey: string,
  durationSec?: number,
  maxWordsPerLine = 3,
  chunkOffsetSec = 0,
  speechRegions: SpeechRegionHint[] = []
): Promise<{ lines: CaptionLine[]; modelUsed: string }> {
  const buffer = Buffer.from(await file.arrayBuffer());
  const base64Audio = buffer.toString('base64');
  const mimeType = file.type || 'audio/wav';

  const durationHint =
    durationSec && Number.isFinite(durationSec) && durationSec > 0
      ? `This audio clip is strictly ${durationSec.toFixed(2)} seconds long (from 0.00s to ${durationSec.toFixed(2)}s). Every startSec and endSec MUST be relative to 0.00s of THIS clip and stay within 0.00 to ${durationSec.toFixed(2)}.`
      : '';

  const wordRangeHint =
    maxWordsPerLine === 1
      ? 'Split the transcript into ultra-short subtitle lines of strictly 1 word per line, ideal for fast vertical reels.'
      : `Split the transcript into crisp subtitle lines of at most ${maxWordsPerLine} words per line, ideal for social media reels and promo videos.`;

  const prompt = [
    'Listen carefully from 0.00s to the very end of the audio and transcribe EVERY SINGLE spoken word verbatim into accurate, natural Sinhala Unicode script (සිංහල).',
    'Do NOT skip, summarize, paraphrase, or omit any words—including short filler words, quieter words, fast speech, or words near the start or end of the clip.',
    'If the speaker uses English words, product/brand names, or numbers mixed with Sinhala, transcribe them accurately (either in clean English or natural Sinhala spelling as spoken) rather than dropping them.',
    wordRangeHint,
    'Never split a Sinhala word mid-word.',
    'Provide tightly synchronized startSec and endSec timestamps (in decimal seconds, e.g. 0.42, 2.18) matching the exact moment each phrase is spoken.',
    'Never overlap consecutive lines (each startSec must be >= the previous endSec).',
    'Only return {"lines": []} if the entire clip has zero human speech.',
    durationHint,
    'Return ONLY valid JSON with shape: {"lines": [{"startSec": 0.5, "endSec": 2.3, "text": "ඔබේ සිහිනය අපි හදනවා"}]}.',
  ]
    .filter(Boolean)
    .join(' ');

  const configuredModel = process.env.GEMINI_MODEL?.trim();
  const fallbackModels = [
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3-flash-preview',
  ];
  // Keep healthy GA models right behind any configured GEMINI_MODEL so
  // temporary 503 high-demand spikes or stalls fail over immediately.
  const candidateModels = Array.from(
    new Set(
      configuredModel ? [configuredModel, ...fallbackModels] : fallbackModels
    )
  );

  const baseGenerationConfig = {
    temperature: 0.0,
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
  };

  const buildRequestBody = (model: string, includeThinkingBudget: boolean) => ({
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
    generationConfig:
      includeThinkingBudget && model.startsWith('gemini-2.5')
        ? {
            ...baseGenerationConfig,
            // Disable slow hidden thinking tokens so 25s audio chunks respond in 2–4s
            thinkingConfig: { thinkingBudget: 0 },
          }
        : baseGenerationConfig,
  });

  const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
  const PER_MODEL_TIMEOUT_MS = 30_000;

  let lastError = 'Gemini API request failed.';

  for (const model of candidateModels) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

    const callModel = async (includeThinkingBudget: boolean) => {
      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => controller.abort(),
        PER_MODEL_TIMEOUT_MS
      );
      try {
        return await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(buildRequestBody(model, includeThinkingBudget)),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }
    };

    let res: Response;
    try {
      res = await callModel(true);
    } catch (netErr) {
      const isAbort =
        netErr instanceof Error &&
        (netErr.name === 'AbortError' || netErr.name === 'TimeoutError');
      lastError = isAbort
        ? `Model ${model} timed out after ${PER_MODEL_TIMEOUT_MS / 1000}s.`
        : `Gemini network error (${model}): ${netErr instanceof Error ? netErr.message : 'Request failed'}`;
      console.warn(`[transcribe] ${lastError} Failing over…`);
      continue;
    }

    // If a specific 2.5 variant rejects thinkingConfig with 400, retry once without it
    if (res.status === 400 && model.startsWith('gemini-2.5')) {
      try {
        res = await callModel(false);
      } catch {
        continue;
      }
    }

    if (res.status === 404) {
      lastError = `Model ${model} unavailable (404).`;
      continue;
    }

    let data: GeminiApiResponse = {};
    try {
      data = (await res.json()) as GeminiApiResponse;
    } catch {
      data = {};
    }

    if (!res.ok) {
      const errMsg = data.error?.message || `HTTP ${res.status}`;
      lastError = `Gemini API error (${model}): ${errMsg}`;
      const isTransient =
        RETRYABLE_STATUSES.has(res.status) ||
        /high demand|overloaded|temporarily|rate limit|quota|unavailable/i.test(
          errMsg
        );

      if (isTransient) {
        console.warn(`[transcribe] ${lastError} Failing over to next model…`);
        continue;
      }

      // Non-retryable error (e.g. invalid API key 401/403)
      throw new Error(lastError);
    }

    const rawText =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim() ?? '';

    if (!rawText) {
      lastError = `Gemini (${model}) returned an empty transcription response.`;
      continue;
    }

    try {
      const parsed = parseGeminiJson(rawText);
      const rawLines = buildCaptionLinesFromGemini(
        parsed.lines ?? [],
        durationSec,
        chunkOffsetSec,
        speechRegions
      );
      // Guarantee every line obeys the selected maxWordsPerLine limit (whole words only)
      const lines = regroupCaptionLines(rawLines, maxWordsPerLine);
      return { lines, modelUsed: model };
    } catch (parseErr) {
      lastError = `Failed to parse Gemini (${model}) JSON: ${parseErr instanceof Error ? parseErr.message : 'Invalid JSON'}`;
      console.warn(`[transcribe] ${lastError} Failing over…`);
      continue;
    }
  }

  throw new Error(lastError);
}

/** Fallback transcription using OpenAI Whisper */
async function transcribeWithOpenAI(
  file: Blob,
  apiKey: string,
  maxWordsPerLine = 3,
  chunkOffsetSec = 0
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
    const shifted = whisperData.words.map((w) => ({
      ...w,
      start: Number((w.start + chunkOffsetSec).toFixed(3)),
      end: Number((w.end + chunkOffsetSec).toFixed(3)),
    }));
    return groupWordsIntoLines(shifted, maxWordsPerLine);
  }

  const fallbackWords = (whisperData.text || '')
    .split(/\s+/)
    .filter((w: string) => w.length > 0);
  if (fallbackWords.length === 0) return [];

  const duration = fallbackWords.length * 0.6;
  const lineId = `whisper-${Date.now()}-${Math.round(chunkOffsetSec * 10)}`;

  return [
    {
      id: lineId,
      startSec: Number(chunkOffsetSec.toFixed(2)),
      endSec: Number((chunkOffsetSec + duration).toFixed(2)),
      words: textToWordTokens(
        lineId,
        fallbackWords.join(' '),
        chunkOffsetSec,
        chunkOffsetSec + duration
      ),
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
    const chunkOffsetRaw = formData.get('chunkOffsetSec');
    const parsedOffset =
      typeof chunkOffsetRaw === 'string' && chunkOffsetRaw.length > 0
        ? parseFloat(chunkOffsetRaw)
        : 0;
    const chunkOffsetSec =
      Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;

    let speechRegions: SpeechRegionHint[] = [];
    const speechRegionsRaw = formData.get('speechRegions');
    if (typeof speechRegionsRaw === 'string' && speechRegionsRaw.trim()) {
      try {
        const parsedRegions = JSON.parse(speechRegionsRaw);
        if (Array.isArray(parsedRegions)) {
          speechRegions = parsedRegions.filter(
            (r): r is SpeechRegionHint =>
              Boolean(
                r &&
                  typeof r.startSec === 'number' &&
                  typeof r.endSec === 'number' &&
                  r.endSec > r.startSec
              )
          );
        }
      } catch {
        speechRegions = [];
      }
    }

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
        maxWordsPerLine,
        chunkOffsetSec,
        speechRegions
      );
      return NextResponse.json({
        lines,
        provider: 'gemini',
        model: modelUsed,
        warning:
          lines.length === 0
            ? 'No spoken speech was detected in this audio section.'
            : undefined,
      });
    }

    const lines = await transcribeWithOpenAI(
      file,
      openAiKey!,
      maxWordsPerLine,
      chunkOffsetSec
    );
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
