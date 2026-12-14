export type WavBitDepth = 16 | 24;

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Decodes any browser-supported audio or video File/Blob into a Web Audio AudioBuffer.
 */
export async function decodeMediaFileToAudioBuffer(
  source: File | Blob
): Promise<AudioBuffer> {
  const AudioContextCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioContextCtor) {
    throw new Error('Web Audio API is not supported in this browser.');
  }

  const arrayBuffer = await source.arrayBuffer();
  const ctx = new AudioContextCtor();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    if (decoded.length === 0) {
      throw new Error('The selected file contains no audio samples.');
    }
    return decoded;
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

/**
 * Encodes a multi-channel AudioBuffer into an uncompressed PCM WAV Blob (16-bit or 24-bit).
 */
export function encodeAudioBufferToWav(
  buffer: AudioBuffer,
  options?: { bitDepth?: WavBitDepth; forceMono?: boolean }
): Blob {
  const bitDepth: WavBitDepth = options?.bitDepth ?? 16;
  const forceMono = Boolean(options?.forceMono);
  const srcChannels = Math.min(buffer.numberOfChannels, 2);
  const numChannels = forceMono ? 1 : srcChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = length * blockAlign;

  const wavBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wavBuffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');

  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM header size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);

  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  const ch0 = buffer.getChannelData(0);
  const ch1 = srcChannels > 1 ? buffer.getChannelData(1) : ch0;

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      let sample: number;
      if (forceMono && srcChannels > 1) {
        sample = 0.5 * (ch0[i] + ch1[i]);
      } else {
        sample = ch === 0 ? ch0[i] : ch1[i];
      }
      const clamped = Math.max(-1, Math.min(1, sample));

      if (bitDepth === 16) {
        const val = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
        view.setInt16(offset, val, true);
        offset += 2;
      } else {
        const val =
          clamped < 0
            ? Math.round(clamped * 0x800000)
            : Math.round(clamped * 0x7fffff);
        view.setUint8(offset, val & 0xff);
        view.setUint8(offset + 1, (val >> 8) & 0xff);
        view.setUint8(offset + 2, (val >> 16) & 0xff);
        offset += 3;
      }
    }
  }

  return new Blob([wavBuffer], { type: 'audio/wav' });
}

export function formatAudioTime(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSecs = Math.floor(rem);
  const tenths = Math.floor((rem - wholeSecs) * 10);
  return `${String(mins).padStart(2, '0')}:${String(wholeSecs).padStart(2, '0')}.${tenths}`;
}
