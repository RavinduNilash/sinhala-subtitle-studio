// ─── Client-Side Audio Extraction & Silence-Aligned Chunking ──────
// Extracts 16 kHz Mono PCM WAV from an uploaded video/audio file and splits
// long clips at natural silence pauses (~24s chunks) with VAD speech-window
// metadata so Gemini transcription timestamps never drift on long videos.

const TARGET_SAMPLE_RATE = 16000;

export interface SpeechRegion {
  startSec: number;
  endSec: number;
}

export interface AudioTranscriptionChunk {
  file: File;
  offsetSec: number;
  durationSec: number;
  speechRegions: SpeechRegion[];
  hasSpeech: boolean;
}

export interface ExtractedAudioChunksResult {
  totalDurationSec: number;
  chunks: AudioTranscriptionChunk[];
}

function writeAsciiString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeMonoWav(samples: Float32Array, sampleRate: number): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  // RIFF chunk descriptor
  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAsciiString(view, 8, 'WAVE');

  // fmt sub-chunk
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM header size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitsPerSample, true);

  // data sub-chunk
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(
      offset,
      clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff,
      true
    );
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Computes active speech regions inside a 16 kHz mono PCM slice using an
 * adaptive noise-floor RMS Voice Activity Detector (20ms frames).
 */
function detectSpeechRegions(
  samples: Float32Array,
  sampleRate: number
): { regions: SpeechRegion[]; hasSpeech: boolean } {
  const frameLen = Math.round(sampleRate * 0.02); // 20ms
  const frameCount = Math.floor(samples.length / frameLen);
  if (frameCount === 0) return { regions: [], hasSpeech: false };

  const rmsDb = new Float32Array(frameCount);
  const sortedDb: number[] = [];

  for (let f = 0; f < frameCount; f++) {
    const start = f * frameLen;
    let sumSq = 0;
    for (let i = 0; i < frameLen; i++) {
      const s = samples[start + i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / frameLen);
    const db = 20 * Math.log10(Math.max(rms, 1e-6));
    rmsDb[f] = db;
    sortedDb.push(db);
  }

  sortedDb.sort((a, b) => a - b);
  const peakDb = sortedDb[Math.min(sortedDb.length - 1, Math.floor(sortedDb.length * 0.96))];
  const floorDb = sortedDb[Math.floor(sortedDb.length * 0.1)];

  // Only treat as completely silent if truly dead digital silence (< -58 dBFS)
  if (peakDb < -58) {
    return { regions: [], hasSpeech: false };
  }

  // Sensitive threshold so quieter Sinhala words & soft sentence endings stay included
  const thresholdDb = Math.max(
    -52,
    Math.min(peakDb - 24, floorDb + Math.max(5, (peakDb - floorDb) * 0.18))
  );

  // Merge active frames allowing intra-phrase pauses up to 320ms
  const maxPauseGapFrames = 16; // 320ms
  const minRegionFrames = 3; // 60ms

  const rawRegions: Array<{ startF: number; endF: number }> = [];
  let inSpeech = false;
  let regionStart = 0;
  let silenceCount = 0;

  for (let f = 0; f < frameCount; f++) {
    const active = rmsDb[f] >= thresholdDb;
    if (active) {
      if (!inSpeech) {
        inSpeech = true;
        regionStart = f;
      }
      silenceCount = 0;
    } else if (inSpeech) {
      silenceCount++;
      if (silenceCount > maxPauseGapFrames) {
        const endF = f - silenceCount + 1;
        if (endF - regionStart >= minRegionFrames) {
          rawRegions.push({ startF: regionStart, endF });
        }
        inSpeech = false;
        silenceCount = 0;
      }
    }
  }

  if (inSpeech) {
    const endF = frameCount - silenceCount;
    if (endF - regionStart >= minRegionFrames) {
      rawRegions.push({ startF: regionStart, endF });
    }
  }

  const regions: SpeechRegion[] = rawRegions.map((r) => ({
    startSec: Number((r.startF * 0.02).toFixed(2)),
    endSec: Number((r.endF * 0.02).toFixed(2)),
  }));

  return { regions, hasSpeech: regions.length > 0 };
}

/**
 * Finds the quietest 140ms valley within `[targetSec - windowRadiusSec, targetSec + windowRadiusSec]`
 * so long audio splits cleanly at a real breath/clause pause instead of mid-word.
 */
function findBestSilenceSplitSample(
  samples: Float32Array,
  sampleRate: number,
  targetSec: number,
  windowRadiusSec = 7
): number {
  const winSamples = Math.round(sampleRate * 0.14); // 140ms pause valley window
  const stepSamples = Math.round(sampleRate * 0.025); // 25ms precision step
  const minSample = Math.max(
    winSamples,
    Math.floor((targetSec - windowRadiusSec) * sampleRate)
  );
  const maxSample = Math.min(
    samples.length - winSamples,
    Math.ceil((targetSec + windowRadiusSec) * sampleRate)
  );

  if (maxSample <= minSample) {
    return Math.min(samples.length, Math.round(targetSec * sampleRate));
  }

  let bestPos = Math.round(targetSec * sampleRate);
  let lowestEnergy = Infinity;

  for (let pos = minSample; pos <= maxSample; pos += stepSamples) {
    let sumSq = 0;
    const half = winSamples >> 1;
    for (let i = pos - half; i < pos + half; i += 2) {
      const s = samples[i];
      sumSq += s * s;
    }
    // Gentle distance tie-breaker so genuinely silent pauses always win over mid-word spots
    const distSec = Math.abs(pos / sampleRate - targetSec);
    const weighted = sumSq * (1 + distSec * 0.015);
    if (weighted < lowestEnergy) {
      lowestEnergy = weighted;
      bestPos = pos;
    }
  }

  return bestPos;
}

/**
 * Decodes and downsamples a video/audio File to 16 kHz mono PCM samples.
 */
async function decodeTo16kMono(file: File): Promise<Float32Array | null> {
  if (typeof window === 'undefined') return null;

  const AudioContextCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioContextCtor || typeof OfflineAudioContext === 'undefined') {
    return null;
  }

  let audioCtx: AudioContext | null = null;
  try {
    let arrayBuffer: ArrayBuffer | null = await file.arrayBuffer();
    audioCtx = new AudioContextCtor();
    const decoded = await audioCtx.decodeAudioData(arrayBuffer);
    arrayBuffer = null;

    const frameCount = Math.max(
      1,
      Math.ceil(decoded.duration * TARGET_SAMPLE_RATE)
    );
    const offlineCtx = new OfflineAudioContext(
      1,
      frameCount,
      TARGET_SAMPLE_RATE
    );

    const source = offlineCtx.createBufferSource();
    source.buffer = decoded;
    source.connect(offlineCtx.destination);
    source.start(0);

    const rendered = await offlineCtx.startRendering();
    return rendered.getChannelData(0);
  } catch (err) {
    console.warn('[audioExtractor] Failed to decode to 16k mono:', err);
    return null;
  } finally {
    if (audioCtx) {
      await audioCtx.close().catch(() => undefined);
    }
  }
}

/**
 * Extracts and splits a video or audio File into silence-aligned ~25-second 16 kHz
 * mono WAV chunks with exact offsets and VAD speech-region hints.
 * Prevents cumulative timestamp drift when transcribing long videos with Gemini.
 */
export async function extractChunkedAudioForTranscription(
  file: File,
  targetChunkSec = 25
): Promise<ExtractedAudioChunksResult> {
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'audio';
  const monoSamples = await decodeTo16kMono(file);

  if (!monoSamples || monoSamples.length === 0) {
    return {
      totalDurationSec: 0,
      chunks: [
        {
          file,
          offsetSec: 0,
          durationSec: 0,
          speechRegions: [],
          hasSpeech: true,
        },
      ],
    };
  }

  const totalDurationSec = monoSamples.length / TARGET_SAMPLE_RATE;

  // Short clips (<= 30s) stay as a single crisp chunk with full VAD speech hints
  if (totalDurationSec <= targetChunkSec + 5) {
    const { regions, hasSpeech } = detectSpeechRegions(
      monoSamples,
      TARGET_SAMPLE_RATE
    );
    const wavBlob = encodeMonoWav(monoSamples, TARGET_SAMPLE_RATE);
    return {
      totalDurationSec,
      chunks: [
        {
          file: new File([wavBlob], `${baseName}.wav`, { type: 'audio/wav' }),
          offsetSec: 0,
          durationSec: totalDurationSec,
          speechRegions: regions,
          hasSpeech,
        },
      ],
    };
  }

  // Split long audio cleanly at the quietest silence valleys every ~targetChunkSec
  const splitPoints: number[] = [0];
  let cursorSec = 0;

  while (totalDurationSec - cursorSec > targetChunkSec + 8) {
    const targetSec = cursorSec + targetChunkSec;
    const splitSample = findBestSilenceSplitSample(
      monoSamples,
      TARGET_SAMPLE_RATE,
      targetSec,
      7
    );
    const splitSec = splitSample / TARGET_SAMPLE_RATE;
    // Safety guard so we always make forward progress
    const safeSample =
      splitSec - cursorSec < 10
        ? Math.min(monoSamples.length, Math.round(targetSec * TARGET_SAMPLE_RATE))
        : splitSample;
    splitPoints.push(safeSample);
    cursorSec = safeSample / TARGET_SAMPLE_RATE;
  }
  splitPoints.push(monoSamples.length);

  const chunks: AudioTranscriptionChunk[] = [];
  for (let i = 0; i < splitPoints.length - 1; i++) {
    const startSample = splitPoints[i];
    const endSample = splitPoints[i + 1];
    if (endSample - startSample < TARGET_SAMPLE_RATE * 0.25) continue;

    const slice = monoSamples.subarray(startSample, endSample);
    const offsetSec = startSample / TARGET_SAMPLE_RATE;
    const durationSec = slice.length / TARGET_SAMPLE_RATE;
    const { regions, hasSpeech } = detectSpeechRegions(
      slice,
      TARGET_SAMPLE_RATE
    );
    const wavBlob = encodeMonoWav(slice, TARGET_SAMPLE_RATE);

    chunks.push({
      file: new File([wavBlob], `${baseName}-part${i + 1}.wav`, {
        type: 'audio/wav',
      }),
      offsetSec,
      durationSec,
      speechRegions: regions,
      hasSpeech,
    });
  }

  return { totalDurationSec, chunks };
}

/**
 * Legacy helper: extracts a single 16 kHz mono WAV File.
 */
export async function extractAudioForTranscription(file: File): Promise<File> {
  const monoSamples = await decodeTo16kMono(file);
  if (!monoSamples) return file;
  const wavBlob = encodeMonoWav(monoSamples, TARGET_SAMPLE_RATE);
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'audio';
  return new File([wavBlob], `${baseName}.wav`, { type: 'audio/wav' });
}
