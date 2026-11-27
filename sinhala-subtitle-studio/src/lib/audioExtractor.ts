// ─── Client-Side Audio Extraction (16 kHz Mono PCM WAV) ───────────
// Extracts a lightweight audio track from an uploaded video file in the
// browser so large 1080p MP4/MOV reels shrink to ~1–2 MB before upload.

const TARGET_SAMPLE_RATE = 16000;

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
 * Extracts and downsamples a video or audio File into a 16 kHz mono WAV File.
 * Falls back to the original file if browser audio decoding is unsupported.
 */
export async function extractAudioForTranscription(file: File): Promise<File> {
  if (typeof window === 'undefined') return file;

  const AudioContextCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioContextCtor || typeof OfflineAudioContext === 'undefined') {
    return file;
  }

  let audioCtx: AudioContext | null = null;
  try {
    const arrayBuffer = await file.arrayBuffer();
    audioCtx = new AudioContextCtor();
    const decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));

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
    const monoSamples = rendered.getChannelData(0);
    const wavBlob = encodeMonoWav(monoSamples, TARGET_SAMPLE_RATE);

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'audio';
    return new File([wavBlob], `${baseName}.wav`, { type: 'audio/wav' });
  } catch (err) {
    console.warn(
      '[audioExtractor] Falling back to original media file:',
      err
    );
    return file;
  } finally {
    if (audioCtx) {
      await audioCtx.close().catch(() => undefined);
    }
  }
}
