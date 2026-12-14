import type {
  NoiseReducerSettings,
  NoiseReductionAnalysis,
  NoiseReductionBandStat,
  NoiseReductionResult,
} from '@/types/audioNoiseReducer';

// ─── Constants ─────────────────────────────────────────────────────
const FFT_SIZE = 2048;
const HOP_SIZE = 512; // 75% overlap for smooth COLA synthesis
const HALF_FFT = FFT_SIZE / 2;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

function linearToDb(amp: number): number {
  return 20 * Math.log10(Math.max(amp, 1e-7));
}

// ─── Fast Radix-2 Cooley-Tukey FFT ─────────────────────────────────
function buildBitReversalTable(n: number): Uint32Array {
  const table = new Uint32Array(n);
  const bits = Math.round(Math.log2(n));
  for (let i = 0; i < n; i++) {
    let rev = 0;
    let x = i;
    for (let b = 0; b < bits; b++) {
      rev = (rev << 1) | (x & 1);
      x >>= 1;
    }
    table[i] = rev;
  }
  return table;
}

const BIT_REV = buildBitReversalTable(FFT_SIZE);

const COS_TABLE = new Float32Array(HALF_FFT);
const SIN_TABLE = new Float32Array(HALF_FFT);
for (let i = 0; i < HALF_FFT; i++) {
  const angle = (-2 * Math.PI * i) / FFT_SIZE;
  COS_TABLE[i] = Math.cos(angle);
  SIN_TABLE[i] = Math.sin(angle);
}

/** Periodic Hann window for perfect overlap-add reconstruction */
const HANN_WINDOW = new Float32Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++) {
  HANN_WINDOW[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / FFT_SIZE));
}

function fftInPlace(real: Float32Array, imag: Float32Array, inverse: boolean): void {
  const n = real.length;

  for (let i = 0; i < n; i++) {
    const j = BIT_REV[i];
    if (j > i) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      let tableIdx = 0;
      for (let j = i; j < i + half; j++) {
        const k = j + half;
        const cos = COS_TABLE[tableIdx];
        const sin = inverse ? -SIN_TABLE[tableIdx] : SIN_TABLE[tableIdx];
        const tre = real[k] * cos - imag[k] * sin;
        const tim = real[k] * sin + imag[k] * cos;
        real[k] = real[j] - tre;
        imag[k] = imag[j] - tim;
        real[j] += tre;
        imag[j] += tim;
        tableIdx += step;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      real[i] *= invN;
      imag[i] *= invN;
    }
  }
}

// ─── Biquad IIR Filters (RBJ Audio EQ Cookbook) ────────────────────
interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function applyBiquad(samples: Float32Array, c: BiquadCoeffs): Float32Array {
  const out = new Float32Array(samples.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const { b0, b1, b2, a1, a2 } = c;

  for (let i = 0; i < samples.length; i++) {
    const x0 = samples[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

function makeHighPassCoeffs(cutoffHz: number, sampleRate: number, q = 0.7071): BiquadCoeffs {
  const freq = clamp(cutoffHz, 15, sampleRate * 0.45);
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: ((1 + cosW0) / 2) / a0,
    b1: -(1 + cosW0) / a0,
    b2: ((1 + cosW0) / 2) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function makeLowPassCoeffs(cutoffHz: number, sampleRate: number, q = 0.7071): BiquadCoeffs {
  const freq = clamp(cutoffHz, 500, sampleRate * 0.48);
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: ((1 - cosW0) / 2) / a0,
    b1: (1 - cosW0) / a0,
    b2: ((1 - cosW0) / 2) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function makePeakingEqCoeffs(
  centerHz: number,
  sampleRate: number,
  gainDb: number,
  q: number
): BiquadCoeffs {
  const freq = clamp(centerHz, 20, sampleRate * 0.47);
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha / A;
  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cosW0) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha / A) / a0,
  };
}

/** Stage 1: Rumble High-Pass, Low-Pass Ceiling, and Multi-Harmonic Power Hum Notch */
function applyPreConditioningFilters(
  input: Float32Array,
  sampleRate: number,
  settings: NoiseReducerSettings
): Float32Array {
  let signal = input;

  // 4th-order cascaded high-pass filter for crisp rumble/wind/handling thump removal
  if (settings.highPassHz > 22) {
    const hp1 = makeHighPassCoeffs(settings.highPassHz, sampleRate, 0.5412);
    const hp2 = makeHighPassCoeffs(settings.highPassHz, sampleRate, 1.3066);
    signal = applyBiquad(applyBiquad(signal, hp1), hp2);
  }

  // 4th-order Butterworth low-pass ceiling to cleanly remove ultrasonic crinkle & static hiss
  if (settings.lowPassHz < Math.min(19500, sampleRate * 0.45)) {
    const lp1 = makeLowPassCoeffs(settings.lowPassHz, sampleRate, 0.5412);
    const lp2 = makeLowPassCoeffs(settings.lowPassHz, sampleRate, 1.3066);
    signal = applyBiquad(applyBiquad(signal, lp1), lp2);
  }

  // Mains hum removal (fundamental + 2nd, 3rd, 4th harmonics via tight peaking cuts)
  if (settings.humFrequency !== 'off' && settings.humNotchStrength > 0) {
    const baseHz = settings.humFrequency;
    const depthRatio = clamp(settings.humNotchStrength / 100, 0, 1);
    const harmonics = [
      { mult: 1, gain: -24 * depthRatio, q: 16 },
      { mult: 2, gain: -18 * depthRatio, q: 18 },
      { mult: 3, gain: -12 * depthRatio, q: 20 },
      { mult: 4, gain: -7 * depthRatio, q: 22 },
    ];
    for (const h of harmonics) {
      const f = baseHz * h.mult;
      if (f < sampleRate * 0.45 && h.gain < -0.5) {
        signal = applyBiquad(
          signal,
          makePeakingEqCoeffs(f, sampleRate, h.gain, h.q)
        );
      }
    }
  }

  return signal;
}

/**
 * Stage 3: Speech-Core Adaptive Downward Expander / Noise Gate.
 * Detects voice activity strictly inside the primary speech band (180 Hz – 2.6 kHz)
 * so high-frequency fabric/plastic crinkling or low-end thumps NEVER falsely open
 * the gate during pauses between spoken sentences.
 */
function applyAdaptiveNoiseGate(
  input: Float32Array,
  sampleRate: number,
  settings: NoiseReducerSettings
): Float32Array {
  if (!settings.gateEnabled || settings.gateReductionDb <= 0.5) {
    return input;
  }

  // Build speech-core sidechain detector (180 Hz – 2600 Hz)
  const sideHP = applyBiquad(input, makeHighPassCoeffs(180, sampleRate, 0.7071));
  const speechSidechain = applyBiquad(
    sideHP,
    makeLowPassCoeffs(2600, sampleRate, 0.7071)
  );

  // Also detect high-band crinkle energy (3.8 kHz+) to reject rustle-only frames
  const highSidechain = applyBiquad(
    input,
    makeHighPassCoeffs(3800, sampleRate, 0.7071)
  );

  const out = new Float32Array(input.length);
  const thresholdLin = dbToLinear(settings.gateThresholdDb);
  const minGain = dbToLinear(-clamp(settings.gateReductionDb, 0, 48));

  const envAttack = Math.exp(-1 / (0.005 * sampleRate)); // 5ms RMS detector attack
  const envRelease = Math.exp(-1 / (0.055 * sampleRate)); // 55ms detector release
  const gainAttack = Math.exp(-1 / (0.006 * sampleRate)); // 6ms crisp gate open
  const gainRelease = Math.exp(-1 / (0.125 * sampleRate)); // 125ms smooth release
  const holdSamples = Math.round(0.095 * sampleRate); // 95ms hold protects word tails

  let speechEnv = 0;
  let highEnv = 0;
  let currentGain = minGain;
  let holdCounter = 0;

  // Soft-knee transition zone around threshold
  const kneeLow = thresholdLin * 0.45;
  const kneeHigh = thresholdLin * 1.45;

  for (let i = 0; i < input.length; i++) {
    const sAbs = Math.abs(speechSidechain[i]);
    const hAbs = Math.abs(highSidechain[i]);

    speechEnv =
      sAbs > speechEnv
        ? envAttack * speechEnv + (1 - envAttack) * sAbs
        : envRelease * speechEnv + (1 - envRelease) * sAbs;
    highEnv =
      hAbs > highEnv
        ? envAttack * highEnv + (1 - envAttack) * hAbs
        : envRelease * highEnv + (1 - envRelease) * hAbs;

    // Penalize detector if high-band crinkle dominates weak low-mid voice energy
    const isRustleDominant =
      settings.transientSuppression > 10 &&
      highEnv > speechEnv * 0.65 &&
      speechEnv < kneeHigh * 1.6;
    const effectiveEnv = isRustleDominant ? speechEnv * 0.25 : speechEnv;

    let targetGain: number;
    if (effectiveEnv >= kneeHigh) {
      targetGain = 1;
      holdCounter = holdSamples;
    } else if (holdCounter > 0) {
      targetGain = 1;
      holdCounter--;
    } else if (effectiveEnv <= kneeLow) {
      targetGain = minGain;
    } else {
      const t = (effectiveEnv - kneeLow) / (kneeHigh - kneeLow);
      const smooth = t * t * (3 - 2 * t);
      targetGain = minGain + smooth * (1 - minGain);
    }

    if (targetGain > currentGain) {
      currentGain = gainAttack * currentGain + (1 - gainAttack) * targetGain;
    } else {
      currentGain = gainRelease * currentGain + (1 - gainRelease) * targetGain;
    }

    out[i] = input[i] * currentGain;
  }

  return out;
}

/** Stage 4: Studio Vocal Clarity EQ + Dynamic De-Esser */
function applyVocalPolish(
  input: Float32Array,
  sampleRate: number,
  settings: NoiseReducerSettings
): Float32Array {
  let signal = input;

  if (settings.voiceClarity > 1) {
    const amt = clamp(settings.voiceClarity / 100, 0, 1);
    // Clean room mud/boxiness around 270 Hz
    signal = applyBiquad(
      signal,
      makePeakingEqCoeffs(270, sampleRate, -3.0 * amt, 1.35)
    );
    // Add vocal intelligibility presence around 2.8 kHz (warm & clear without amplifying rustle)
    signal = applyBiquad(
      signal,
      makePeakingEqCoeffs(2800, sampleRate, 3.4 * amt, 1.15)
    );
    // Only add air shimmer if lowPassHz allows high-band air
    if (sampleRate >= 24000 && settings.lowPassHz >= 11000) {
      signal = applyBiquad(
        signal,
        makePeakingEqCoeffs(8500, sampleRate, 1.5 * amt, 0.9)
      );
    }
  }

  // Gentle dynamic de-esser in the 5.5–7.5 kHz sibilance band
  if (settings.deEsser > 1 && sampleRate >= 22050) {
    const amt = clamp(settings.deEsser / 100, 0, 1);
    const sibBand = applyBiquad(
      signal,
      makePeakingEqCoeffs(6000, sampleRate, 10, 2.0)
    );
    const attenTrack = applyBiquad(
      signal,
      makePeakingEqCoeffs(6000, sampleRate, -10.5 * amt, 1.6)
    );

    const out = new Float32Array(signal.length);
    const attack = Math.exp(-1 / (0.002 * sampleRate));
    const release = Math.exp(-1 / (0.045 * sampleRate));
    let envSib = 0;
    let envFull = 0;

    for (let i = 0; i < signal.length; i++) {
      const s = Math.abs(sibBand[i] - signal[i]);
      const f = Math.abs(signal[i]);
      envSib =
        s > envSib
          ? attack * envSib + (1 - attack) * s
          : release * envSib + (1 - release) * s;
      envFull =
        f > envFull
          ? attack * envFull + (1 - attack) * f
          : release * envFull + (1 - release) * f;

      const sibRatio = envSib / (envFull + 1e-5);
      const blend = clamp((sibRatio - 0.14) * 3.0 * amt, 0, 1);
      out[i] = signal[i] * (1 - blend) + attenTrack[i] * blend;
    }
    signal = out;
  }

  return signal;
}

/** Soft-knee broadcast peak limiter + optional RMS loudness normalization */
function applyLoudnessAndLimiter(
  channels: Float32Array[],
  settings: NoiseReducerSettings
): number {
  let sumSq = 0;
  let activeCount = 0;

  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      // Measure RMS over active speech frames above -40 dBFS
      if (a > 0.01) {
        sumSq += ch[i] * ch[i];
        activeCount++;
      }
    }
  }

  let totalGainLin = dbToLinear(clamp(settings.outputGainDb, -12, 12));

  if (settings.normalizeLoudness && activeCount > 64) {
    const activeRms = Math.sqrt(sumSq / activeCount);
    const targetRms = dbToLinear(-15.5); // Clean podcast/reel loudness
    const autoGain = clamp(targetRms / Math.max(activeRms, 1e-5), 0.25, 5.5);
    totalGainLin *= autoGain;
  }

  // Apply gain + smooth tanh soft-knee limiter at -1 dBTP (0.891)
  const ceiling = 0.891;
  const knee = 0.76;
  let finalPeak = 0;

  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      let s = ch[i] * totalGainLin;
      const a = Math.abs(s);
      if (a > knee) {
        const excess = (a - knee) / (ceiling - knee);
        const limited = knee + (ceiling - knee) * Math.tanh(excess);
        s = Math.sign(s) * limited;
      }
      if (Math.abs(s) > finalPeak) finalPeak = Math.abs(s);
      ch[i] = s;
    }
  }

  return linearToDb(finalPeak);
}

/** Estimate noise floor (12th percentile frame RMS in dBFS) */
function estimateNoiseFloorDb(samples: Float32Array, sampleRate: number): number {
  const frameLen = Math.max(256, Math.round(sampleRate * 0.04));
  const energies: number[] = [];

  for (let offset = 0; offset + frameLen <= samples.length; offset += frameLen) {
    let sum = 0;
    for (let i = 0; i < frameLen; i++) {
      const v = samples[offset + i];
      sum += v * v;
    }
    const rms = Math.sqrt(sum / frameLen);
    if (rms > 1e-6) {
      energies.push(rms);
    }
  }

  if (energies.length === 0) return -70;
  energies.sort((a, b) => a - b);
  const idx = Math.min(energies.length - 1, Math.floor(energies.length * 0.12));
  return clamp(linearToDb(energies[idx]), -75, -5);
}

/** Downsample waveform to peak buckets for crisp canvas visualization */
export function computeWaveformPeaks(
  buffer: AudioBuffer,
  bucketCount = 480
): Float32Array {
  const peaks = new Float32Array(bucketCount);
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const total = ch0.length;
  const samplesPerBucket = Math.max(1, Math.floor(total / bucketCount));

  for (let b = 0; b < bucketCount; b++) {
    const start = b * samplesPerBucket;
    const end = Math.min(total, start + samplesPerBucket);
    let max = 0;
    const stride = Math.max(1, Math.floor((end - start) / 64));
    for (let i = start; i < end; i += stride) {
      const a0 = Math.abs(ch0[i]);
      const a1 = ch1 ? Math.abs(ch1[i]) : 0;
      const m = a0 > a1 ? a0 : a1;
      if (m > max) max = m;
    }
    peaks[b] = max;
  }
  return peaks;
}

interface SpectralChannelResult {
  samples: Float32Array;
  binGainAccum: Float64Array;
  frameCount: number;
  usedManualNoisePrint: boolean;
}

/**
 * Fast normalized pitch-periodicity detector (85 Hz – 430 Hz) per STFT frame.
 * Distinguishes true harmonic human speech (corr ~0.65–0.99) from loud
 * non-harmonic fabric/plastic crinkling and handling bursts (corr ~0.15–0.40).
 */
function computeFramePitchHarmonicity(
  input: Float32Array,
  sampleRate: number,
  numFrames: number
): Float32Array {
  const pitchCorr = new Float32Array(numFrames);
  // Downsample stride to ~12–16 kHz for fast accurate pitch autocorrelation
  const stride = Math.max(1, Math.round(sampleRate / 16000));
  const effSr = sampleRate / stride;
  const minLag = Math.max(4, Math.floor(effSr / 430));
  const maxLag = Math.min(Math.floor(FFT_SIZE / stride / 2) - 2, Math.ceil(effSr / 85));
  const winLen = Math.floor(FFT_SIZE / stride);
  const dec = new Float32Array(winLen);

  for (let f = 0; f < numFrames; f++) {
    const pos = f * HOP_SIZE;
    let mean = 0;
    for (let i = 0; i < winLen; i++) {
      const s = input[pos + i * stride];
      dec[i] = s;
      mean += s;
    }
    mean /= winLen;

    let energy = 0;
    for (let i = 0; i < winLen; i++) {
      dec[i] -= mean;
      energy += dec[i] * dec[i];
    }
    if (energy < 1e-7) {
      pitchCorr[f] = 0;
      continue;
    }

    let best = 0;
    for (let lag = minLag; lag <= maxLag; lag += 2) {
      let num = 0;
      let e1 = 0;
      let e2 = 0;
      for (let i = lag; i < winLen; i += 2) {
        const a = dec[i];
        const b = dec[i - lag];
        num += a * b;
        e1 += a * a;
        e2 += b * b;
      }
      const c = num / (Math.sqrt(e1 * e2) + 1e-12);
      if (c > best) best = c;
    }
    pitchCorr[f] = clamp(best, 0, 1);
  }

  return pitchCorr;
}

/**
 * Stage 2: Decision-Directed STFT Spectral Denoiser + Pitch-Harmonic VAD
 * Non-Stationary Rustle/Crinkle Suppressor + Spectral De-Reverb.
 */
async function spectralDenoiseChannel(
  input: Float32Array,
  sampleRate: number,
  settings: NoiseReducerSettings,
  onSliceProgress?: (ratio: number) => void
): Promise<SpectralChannelResult> {
  const nBins = HALF_FFT + 1;
  const length = input.length;

  const hasSpectralWork =
    settings.reductionStrength > 0.5 ||
    settings.transientSuppression > 0.5 ||
    settings.deReverb > 0.5;

  if (!hasSpectralWork || length < FFT_SIZE) {
    return {
      samples: new Float32Array(input),
      binGainAccum: new Float64Array(nBins).fill(1),
      frameCount: 1,
      usedManualNoisePrint: false,
    };
  }

  const numFrames = Math.max(1, Math.floor((length - FFT_SIZE) / HOP_SIZE) + 1);
  const real = new Float32Array(FFT_SIZE);
  const imag = new Float32Array(FFT_SIZE);

  // ── Pass 1: Build Noise Power Spectrum Profile ───────────────────
  const noisePower = new Float64Array(nBins);
  let usedManualNoisePrint = false;

  const region = settings.noisePrintRegion;
  if (
    region &&
    region.endSec - region.startSec >= 0.08 &&
    region.startSec >= 0
  ) {
    const startSample = clamp(
      Math.floor(region.startSec * sampleRate),
      0,
      length - FFT_SIZE
    );
    const endSample = clamp(
      Math.ceil(region.endSec * sampleRate),
      startSample + FFT_SIZE,
      length
    );
    let printFrames = 0;

    for (let pos = startSample; pos + FFT_SIZE <= endSample; pos += HOP_SIZE) {
      for (let i = 0; i < FFT_SIZE; i++) {
        real[i] = input[pos + i] * HANN_WINDOW[i];
        imag[i] = 0;
      }
      fftInPlace(real, imag, false);
      for (let k = 0; k < nBins; k++) {
        noisePower[k] += real[k] * real[k] + imag[k] * imag[k];
      }
      printFrames++;
    }

    if (printFrames > 0) {
      for (let k = 0; k < nBins; k++) {
        noisePower[k] /= printFrames;
      }
      usedManualNoisePrint = true;
    }
  }

  const binHz = sampleRate / FFT_SIZE;
  const voiceBinStart = clamp(Math.floor(165 / binHz), 1, HALF_FFT);
  const voiceBinEnd = clamp(Math.ceil(2200 / binHz), voiceBinStart, HALF_FFT);
  const rustleBinStart = clamp(Math.floor(2600 / binHz), 1, HALF_FFT);
  const rustleBinEnd = clamp(Math.ceil(14000 / binHz), rustleBinStart, HALF_FFT);
  const sfmBinStart = clamp(Math.floor(1800 / binHz), 1, HALF_FFT);
  const sfmBinEnd = clamp(Math.ceil(10000 / binHz), sfmBinStart, HALF_FFT);

  // Compute harmonic pitch periodicity across all frames to separate real speech from rustling
  const transientAmt = clamp(settings.transientSuppression / 100, 0, 1);
  const pitchCorr =
    transientAmt > 0.05
      ? computeFramePitchHarmonicity(input, sampleRate, numFrames)
      : new Float32Array(numFrames).fill(1);

  // Compute per-frame RMS energy and build a dilated speech-protection mask
  // so unvoiced consonants adjacent to vowels stay 100% intact while pause rustles are cleanly cut
  const frameRms = new Float32Array(numFrames);
  const rmsForSort: number[] = [];
  for (let f = 0; f < numFrames; f++) {
    const pos = f * HOP_SIZE;
    let sum = 0;
    for (let i = 0; i < FFT_SIZE; i += 4) {
      const s = input[pos + i];
      sum += s * s;
    }
    const r = Math.sqrt(sum / (FFT_SIZE / 4));
    frameRms[f] = r;
    if (r > 1e-5) rmsForSort.push(r);
  }
  rmsForSort.sort((a, b) => a - b);
  const p80Rms =
    rmsForSort.length > 0
      ? rmsForSort[Math.min(rmsForSort.length - 1, Math.floor(rmsForSort.length * 0.8))]
      : 0.05;
  const speechEnergyFloor = Math.max(p80Rms * 0.08, 0.004);

  // Core voiced frames: strong harmonic pitch + meaningful vocal energy
  const coreVoiced = new Uint8Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    if (pitchCorr[f] >= 0.54 && frameRms[f] >= speechEnergyFloor) {
      coreVoiced[f] = 1;
    }
  }

  // Require at least 2 consecutive voiced frames to ignore isolated 1-frame impulse artifacts
  const cleanVoiced = new Uint8Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    if (
      coreVoiced[f] === 1 &&
      ((f > 0 && coreVoiced[f - 1] === 1) ||
        (f + 1 < numFrames && coreVoiced[f + 1] === 1))
    ) {
      cleanVoiced[f] = 1;
    }
  }

  // Dilate smoothly by ±4 frames (~43 ms) to protect consonants & word onsets/tails
  // without letting adjacent pause rustles bleed into the speech window
  const speechMask = new Float32Array(numFrames);
  const DILATE = 4;
  for (let f = 0; f < numFrames; f++) {
    if (cleanVoiced[f] === 1) {
      speechMask[f] = 1;
      for (let d = 1; d <= DILATE; d++) {
        const w = 1 - (d / (DILATE + 1)) * 0.45;
        if (f - d >= 0 && w > speechMask[f - d]) speechMask[f - d] = w;
        if (f + d < numFrames && w > speechMask[f + d]) speechMask[f + d] = w;
      }
    }
  }

  if (!usedManualNoisePrint) {
    // Prefer non-voiced frames (including quiet room + rustle background) for auto noise profile
    const candidates: Array<{ frameIdx: number; energy: number }> = [];
    const sampleStep = Math.max(1, Math.floor(numFrames / 450));

    for (let f = 0; f < numFrames; f += sampleStep) {
      const e = frameRms[f] * frameRms[f];
      if (e > 1e-10) {
        candidates.push({ frameIdx: f, energy: e });
      }
    }

    candidates.sort((a, b) => a.energy - b.energy);
    const pickCount = clamp(
      Math.ceil(candidates.length * 0.16),
      3,
      Math.min(56, candidates.length)
    );

    if (pickCount > 0) {
      for (let p = 0; p < pickCount; p++) {
        const pos = candidates[p].frameIdx * HOP_SIZE;
        for (let i = 0; i < FFT_SIZE; i++) {
          real[i] = input[pos + i] * HANN_WINDOW[i];
          imag[i] = 0;
        }
        fftInPlace(real, imag, false);
        for (let k = 0; k < nBins; k++) {
          noisePower[k] += real[k] * real[k] + imag[k] * imag[k];
        }
      }
      for (let k = 0; k < nBins; k++) {
        noisePower[k] /= pickCount;
      }
    }
  }

  // ── Pass 2: Decision-Directed Wiener + Harmonic Rustle Stripper + De-Reverb ──
  const output = new Float32Array(length);
  const windowNorm = new Float32Array(length);

  const strength = clamp(settings.reductionStrength / 100, 0, 1);
  const sensitivity = clamp(settings.sensitivity, 0.5, 3.0);
  const floorAmp = dbToLinear(clamp(settings.spectralFloorDb, -60, -6));
  const alphaDD = clamp(settings.temporalSmoothing, 0.5, 0.98);
  const smoothRadius = clamp(Math.round(settings.frequencySmoothing), 0, 5);
  const deReverbAmt = clamp(settings.deReverb / 100, 0, 1);

  const overSub = (0.85 + 2.2 * strength) * sensitivity;
  const prevCleanPower = new Float64Array(nBins);
  const rawGains = new Float32Array(nBins);
  const smoothedGains = new Float32Array(nBins);
  const prevGains = new Float32Array(nBins).fill(1);
  const binGainAccum = new Float64Array(nBins);

  // Late-reverb ring buffer (2-frame / ~21ms early-reflection guard)
  const reverbPow = new Float64Array(nBins);
  const delayedPow1 = new Float64Array(nBins);
  const delayedPow2 = new Float64Array(nBins);
  const magSqFrame = new Float64Array(nBins);

  // Adaptive non-stationary noise tracker
  const adaptiveNoise = new Float64Array(noisePower);
  const YIELD_EVERY = 96;

  for (let f = 0; f < numFrames; f++) {
    const pos = f * HOP_SIZE;

    for (let i = 0; i < FFT_SIZE; i++) {
      real[i] = input[pos + i] * HANN_WINDOW[i];
      imag[i] = 0;
    }
    fftInPlace(real, imag, false);

    // 1. Frame spectral features
    let voiceBandSum = 0;
    let rustleBandSum = 0;
    let sfmLogSum = 0;
    let sfmLinSum = 0;
    const sfmCount = sfmBinEnd - sfmBinStart + 1;

    for (let k = 0; k < nBins; k++) {
      const p = real[k] * real[k] + imag[k] * imag[k];
      magSqFrame[k] = p;
      if (k >= voiceBinStart && k <= voiceBinEnd) voiceBandSum += p;
      if (k >= rustleBinStart && k <= rustleBinEnd) rustleBandSum += p;
      if (k >= sfmBinStart && k <= sfmBinEnd) {
        sfmLogSum += Math.log(p + 1e-12);
        sfmLinSum += p;
      }
    }

    const voiceBandMean =
      voiceBandSum / Math.max(1, voiceBinEnd - voiceBinStart + 1);
    const rustleBandMean =
      rustleBandSum / Math.max(1, rustleBinEnd - rustleBinStart + 1);

    // Spectral flatness in 1.8–10 kHz: tonal speech low, plastic/fabric crinkle high
    const geomMean = Math.exp(sfmLogSum / Math.max(1, sfmCount));
    const arithMean = sfmLinSum / Math.max(1, sfmCount) + 1e-12;
    const spectralFlatness = clamp(geomMean / arithMean, 0, 1);

    const rustleToVoiceRatio = rustleBandMean / (voiceBandMean + 1e-9);
    const frameSpeechPresence = speechMask[f]; // 0 = non-speech pause, 1 = active voice
    const isNonSpeechFrame = frameSpeechPresence < 0.25;

    // 2. Per-bin Wiener + De-Reverb + Harmonic-Guided Rustle Suppression
    for (let k = 0; k < nBins; k++) {
      const magSq = magSqFrame[k];
      const freq = k * binHz;

      // Update adaptive noise spectrum aggressively on confirmed non-speech frames
      // so plastic-bag rustles in pauses directly train the noise model!
      if (isNonSpeechFrame) {
        adaptiveNoise[k] =
          0.78 * adaptiveNoise[k] + 0.22 * Math.max(magSq, noisePower[k]);
      } else {
        adaptiveNoise[k] = 0.985 * adaptiveNoise[k] + 0.015 * noisePower[k];
      }

      // Late reverberation power (decays with ~220ms room RT60)
      reverbPow[k] = 0.82 * reverbPow[k] + 0.18 * delayedPow2[k];
      const reverbNoise =
        deReverbAmt > 0 ? reverbPow[k] * (0.45 * deReverbAmt) : 0;

      const baseNoise =
        transientAmt > 0
          ? Math.max(
              noisePower[k],
              noisePower[k] * (1 - 0.82 * transientAmt) +
                adaptiveNoise[k] * (0.82 * transientAmt)
            )
          : noisePower[k];

      const voiceProtect = freq >= 170 && freq <= 2600 ? 0.85 : 1.15;
      const nPow = Math.max(
        baseNoise * overSub * voiceProtect + reverbNoise,
        1e-14
      );

      const postSnr = magSq / nPow;
      const instantPrior = Math.max(postSnr - 1, 0);
      const priorSnr =
        f === 0
          ? instantPrior
          : alphaDD * (prevCleanPower[k] / nPow) + (1 - alphaDD) * instantPrior;

      const wiener = priorSnr / (priorSnr + 1);
      let g = 1 - strength * (1 - Math.max(wiener, floorAmp));

      // Non-stationary plastic/fabric rustle & crinkle suppressor
      if (transientAmt > 0.01) {
        // A) Non-speech pause frames (pitchCorr low & outside voice mask):
        //    crushing pause rustles & handling bursts down to clean silence!
        if (frameSpeechPresence < 0.95) {
          const nonSpeechWeight = 1 - frameSpeechPresence;
          const pauseAtten = clamp(nonSpeechWeight * transientAmt * 0.97, 0, 0.97);
          g *= 1 - pauseAtten * (1 - floorAmp * 0.45);
        }

        // B) Overlapping crinkle riding ON TOP of active speech (>= 2.2 kHz):
        //    Use local harmonic prominence: voice harmonics stick out sharply above
        //    neighboring bins, while plastic-bag crinkling is broadband & spectrally flat!
        if (freq >= 2200 && frameSpeechPresence >= 0.25) {
          const lo = Math.max(1, k - 4);
          const hi = Math.min(nBins - 1, k + 4);
          let localMean = 0;
          for (let j = lo; j <= hi; j++) localMean += magSqFrame[j];
          localMean /= hi - lo + 1;
          // Peak-to-local-mean ratio: tonal vocal harmonic > 2.2, flat crinkle ~ 0.6–1.6
          const prominence = magSq / (localMean + 1e-12);
          const isFlatBroadband = prominence < 2.1;

          const freqRamp = clamp((freq - 2100) / 2400, 0.15, 1);
          const flatnessDrive = clamp((spectralFlatness - 0.08) / 0.26, 0, 1);
          const tiltDrive = clamp((rustleToVoiceRatio - 0.008) / 0.08, 0, 1);

          const crinkleProb = clamp(
            (isFlatBroadband ? 0.55 : 0.12) +
              flatnessDrive * 0.55 +
              tiltDrive * 0.45,
            0,
            1
          );
          const speechCrinkleCut = clamp(
            crinkleProb * transientAmt * freqRamp * 0.88,
            0,
            0.92
          );
          g *= 1 - speechCrinkleCut * (1 - floorAmp);
        }
      }

      rawGains[k] = clamp(g, floorAmp * 0.4, 1);

      delayedPow2[k] = delayedPow1[k];
      delayedPow1[k] = magSq;
    }

    // 3. Frequency-bin smoothing to remove isolated musical-noise chirps
    if (smoothRadius > 0) {
      for (let k = 0; k < nBins; k++) {
        const start = Math.max(0, k - smoothRadius);
        const end = Math.min(nBins - 1, k + smoothRadius);
        let sum = 0;
        for (let j = start; j <= end; j++) {
          sum += rawGains[j];
        }
        smoothedGains[k] = sum / (end - start + 1);
      }
    } else {
      smoothedGains.set(rawGains);
    }

    // 4. Fast attack / smooth release gain ballistics per bin
    for (let k = 0; k < nBins; k++) {
      const gTarget = smoothedGains[k];
      const gPrev = prevGains[k];
      const coeff = gTarget > gPrev ? 0.62 : 0.34;
      const g = gPrev + coeff * (gTarget - gPrev);
      prevGains[k] = g;
      binGainAccum[k] += g;

      real[k] *= g;
      imag[k] *= g;
      prevCleanPower[k] = real[k] * real[k] + imag[k] * imag[k];

      if (k > 0 && k < HALF_FFT) {
        const mirror = FFT_SIZE - k;
        real[mirror] = real[k];
        imag[mirror] = -imag[k];
      }
    }

    fftInPlace(real, imag, true);

    for (let i = 0; i < FFT_SIZE; i++) {
      const idx = pos + i;
      const w = HANN_WINDOW[i];
      output[idx] += real[i] * w;
      windowNorm[idx] += w * w;
    }

    if (f % YIELD_EVERY === 0) {
      onSliceProgress?.(f / numFrames);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  for (let i = 0; i < length; i++) {
    output[i] = windowNorm[i] > 1e-6 ? output[i] / windowNorm[i] : input[i];
  }

  return {
    samples: output,
    binGainAccum,
    frameCount: numFrames,
    usedManualNoisePrint,
  };
}

function summarizeFrequencyBands(
  binGainAccum: Float64Array,
  frameCount: number,
  sampleRate: number
): NoiseReductionBandStat[] {
  const binHz = sampleRate / FFT_SIZE;
  const bands: Array<{ label: string; rangeHz: string; lo: number; hi: number }> = [
    { label: 'Rumble', rangeHz: '20–150 Hz', lo: 20, hi: 150 },
    { label: 'Low-Mid', rangeHz: '150–600 Hz', lo: 150, hi: 600 },
    { label: 'Voice', rangeHz: '0.6–3 kHz', lo: 600, hi: 3000 },
    { label: 'Presence', rangeHz: '3–7 kHz', lo: 3000, hi: 7000 },
    { label: 'Air / Hiss', rangeHz: '7–16 kHz', lo: 7000, hi: 16000 },
  ];

  return bands.map((b) => {
    const startBin = clamp(Math.floor(b.lo / binHz), 1, HALF_FFT);
    const endBin = clamp(Math.ceil(b.hi / binHz), startBin, HALF_FFT);
    let gainSum = 0;
    let count = 0;
    for (let k = startBin; k <= endBin; k++) {
      gainSum += binGainAccum[k] / Math.max(frameCount, 1);
      count++;
    }
    const avgGain = count > 0 ? gainSum / count : 1;
    const avgReductionDb = Math.max(0, -linearToDb(avgGain));
    return {
      label: b.label,
      rangeHz: b.rangeHz,
      avgReductionDb: Number(avgReductionDb.toFixed(1)),
    };
  });
}

/**
 * Pure PCM multi-channel DSP pipeline (works in both browser AudioBuffer and Node tests).
 */
export async function processPcmChannelsNoiseReduction(
  inputChannels: Float32Array[],
  sampleRate: number,
  settings: NoiseReducerSettings,
  onProgress?: (percent: number, stage: string) => void
): Promise<{
  processedChannels: Float32Array[];
  analysis: NoiseReductionAnalysis;
}> {
  const numChannels = Math.min(inputChannels.length, 2);
  const length = inputChannels[0]?.length ?? 0;

  onProgress?.(4, 'Analyzing audio noise floor…');
  const originalNoiseFloorDb = estimateNoiseFloorDb(inputChannels[0], sampleRate);

  const processedChannels: Float32Array[] = [];
  let combinedBinGains: Float64Array = new Float64Array(HALF_FFT + 1);
  let totalFrames = 0;
  let usedManualNoisePrint = false;

  const wet = clamp(settings.dryWetMix / 100, 0, 1);
  const dry = 1 - wet;

  for (let ch = 0; ch < numChannels; ch++) {
    const raw = inputChannels[ch];
    const chPrefix = numChannels > 1 ? `Channel ${ch + 1}/${numChannels}: ` : '';

    onProgress?.(
      Math.round(8 + (ch / numChannels) * 80),
      `${chPrefix}Removing rumble, hiss & hum…`
    );
    const filtered = applyPreConditioningFilters(raw, sampleRate, settings);

    const spectral = await spectralDenoiseChannel(
      filtered,
      sampleRate,
      settings,
      (ratio) => {
        const base = 14 + (ch / numChannels) * 70;
        const span = (1 / numChannels) * 58;
        onProgress?.(
          Math.round(base + ratio * span),
          `${chPrefix}Spectral & rustle reduction (${Math.round(ratio * 100)}%)…`
        );
      }
    );

    if (ch === 0) {
      combinedBinGains = spectral.binGainAccum;
      totalFrames = spectral.frameCount;
      usedManualNoisePrint = spectral.usedManualNoisePrint;
    }

    onProgress?.(
      Math.round(74 + (ch / numChannels) * 14),
      `${chPrefix}Speech-core gate & vocal polish…`
    );
    const gated = applyAdaptiveNoiseGate(spectral.samples, sampleRate, settings);
    const polished = applyVocalPolish(gated, sampleRate, settings);

    const mixed = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      mixed[i] = polished[i] * wet + raw[i] * dry;
    }
    processedChannels.push(mixed);
  }

  onProgress?.(92, 'Leveling loudness & soft peak limiting…');
  const peakLevelDb = applyLoudnessAndLimiter(processedChannels, settings);

  const cleanedNoiseFloorDb = estimateNoiseFloorDb(
    processedChannels[0],
    sampleRate
  );
  const estimatedSnrGainDb = Math.max(
    0,
    Number((originalNoiseFloorDb - cleanedNoiseFloorDb).toFixed(1))
  );

  const bandStats = summarizeFrequencyBands(
    combinedBinGains,
    totalFrames,
    sampleRate
  );

  const analysis: NoiseReductionAnalysis = {
    originalNoiseFloorDb: Number(originalNoiseFloorDb.toFixed(1)),
    cleanedNoiseFloorDb: Number(cleanedNoiseFloorDb.toFixed(1)),
    estimatedSnrGainDb,
    peakLevelDb: Number(peakLevelDb.toFixed(1)),
    bandStats,
    usedManualNoisePrint,
  };

  return { processedChannels, analysis };
}

/**
 * Runs the full multi-stage studio noise reduction pipeline on a decoded AudioBuffer.
 * Produces a clean AudioBuffer, waveform peak envelopes, and acoustic analysis stats.
 */
export async function processAudioNoiseReduction(
  sourceBuffer: AudioBuffer,
  settings: NoiseReducerSettings,
  onProgress?: (percent: number, stage: string) => void
): Promise<NoiseReductionResult> {
  const sampleRate = sourceBuffer.sampleRate;
  const numChannels = Math.min(sourceBuffer.numberOfChannels, 2);
  const length = sourceBuffer.length;

  const inputChannels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    inputChannels.push(sourceBuffer.getChannelData(ch));
  }

  const { processedChannels, analysis } = await processPcmChannelsNoiseReduction(
    inputChannels,
    sampleRate,
    settings,
    onProgress
  );

  const offlineCtx = new OfflineAudioContext(numChannels, length, sampleRate);
  const cleanedBuffer = offlineCtx.createBuffer(numChannels, length, sampleRate);
  for (let ch = 0; ch < numChannels; ch++) {
    cleanedBuffer.getChannelData(ch).set(processedChannels[ch]);
  }

  onProgress?.(98, 'Building waveform comparison…');
  const originalPeaks = computeWaveformPeaks(sourceBuffer);
  const cleanedPeaks = computeWaveformPeaks(cleanedBuffer);

  onProgress?.(100, 'Clean audio ready!');
  return {
    cleanedBuffer,
    analysis,
    originalPeaks,
    cleanedPeaks,
  };
}
