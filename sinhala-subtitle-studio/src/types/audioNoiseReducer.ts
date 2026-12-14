export type HumFrequencyMode = 'off' | 50 | 60;

export interface NoisePrintRegion {
  startSec: number;
  endSec: number;
}

export interface NoiseReducerSettings {
  /** Overall spectral noise subtraction intensity (0–100%) */
  reductionStrength: number;
  /** Multiplier on estimated noise threshold (0.5–3.0; higher catches more noise) */
  sensitivity: number;
  /** Residual spectral floor in dB (-60 to -6 dB) to avoid hollow digital silence */
  spectralFloorDb: number;
  /** Smoothing across neighboring FFT bins (0–5) to eliminate musical-noise chirps */
  frequencySmoothing: number;
  /** Decision-directed temporal smoothing alpha (0.50–0.98) */
  temporalSmoothing: number;
  /** Non-stationary fabric/plastic rustle, crinkle & mic-handling suppressor (0–100%) */
  transientSuppression: number;
  /** Spectral room echo / late reverb tail cleaner (0–100%) */
  deReverb: number;
  /** High-pass rumble filter cutoff in Hz (20–250 Hz) */
  highPassHz: number;
  /** Low-pass hiss ceiling cutoff in Hz (6000–20000 Hz) */
  lowPassHz: number;
  /** Mains electrical hum removal frequency ('off' | 50 | 60 Hz) */
  humFrequency: HumFrequencyMode;
  /** Depth of hum notch filters including 2nd & 3rd harmonics (0–100%) */
  humNotchStrength: number;
  /** Enable speech-band adaptive downward noise gate / expander during pauses */
  gateEnabled: boolean;
  /** Gate activation threshold in dBFS (-65 to -20 dB) */
  gateThresholdDb: number;
  /** Maximum attenuation applied below gate threshold (0–48 dB) */
  gateReductionDb: number;
  /** Studio vocal clarity EQ: cuts 260Hz mud & boosts 3.2kHz presence (0–100%) */
  voiceClarity: number;
  /** Gentle sibilance reduction around 5.5–8.5 kHz (0–100%) */
  deEsser: number;
  /** Normalize vocal output to balanced broadcast loudness with soft peak limiter */
  normalizeLoudness: boolean;
  /** Output makeup gain in dB (-12 to +12 dB) */
  outputGainDb: number;
  /** Blend between cleaned signal (100%) and original dry signal (0%) */
  dryWetMix: number;
  /** Optional user-selected noise-only region for exact noise print profiling */
  noisePrintRegion: NoisePrintRegion | null;
}

export interface NoiseReducerPreset {
  id: string;
  name: string;
  description: string;
  settings: Omit<NoiseReducerSettings, 'noisePrintRegion'>;
}

/**
 * Tuned default optimized for real-world mobile / WhatsApp Sinhala voice clips
 * containing room hiss, handling rustle/crinkling, and light room echo.
 */
export const DEFAULT_NOISE_REDUCER_SETTINGS: NoiseReducerSettings = {
  reductionStrength: 84,
  sensitivity: 1.75,
  spectralFloorDb: -42,
  frequencySmoothing: 3,
  temporalSmoothing: 0.91,
  transientSuppression: 90,
  deReverb: 48,
  highPassHz: 140,
  lowPassHz: 6800,
  humFrequency: 'off',
  humNotchStrength: 70,
  gateEnabled: true,
  gateThresholdDb: -34,
  gateReductionDb: 36,
  voiceClarity: 28,
  deEsser: 45,
  normalizeLoudness: true,
  outputGainDb: 0,
  dryWetMix: 100,
  noisePrintRegion: null,
};

export const NOISE_REDUCER_PRESETS: NoiseReducerPreset[] = [
  {
    id: 'voice-note-rustle',
    name: 'Voice Note / Rustle Fix',
    description:
      'Tuned for phone & WhatsApp clips: kills fabric/plastic crinkling, handling thumps & room echo while keeping Sinhala voice crystal clear',
    settings: {
      reductionStrength: 84,
      sensitivity: 1.75,
      spectralFloorDb: -42,
      frequencySmoothing: 3,
      temporalSmoothing: 0.91,
      transientSuppression: 90,
      deReverb: 48,
      highPassHz: 140,
      lowPassHz: 6800,
      humFrequency: 'off',
      humNotchStrength: 70,
      gateEnabled: true,
      gateThresholdDb: -34,
      gateReductionDb: 36,
      voiceClarity: 28,
      deEsser: 45,
      normalizeLoudness: true,
      outputGainDb: 0,
      dryWetMix: 100,
    },
  },
  {
    id: 'studio-podcast',
    name: 'Studio Podcast',
    description: 'Clean broadcast clarity with natural vocal warmth',
    settings: {
      reductionStrength: 72,
      sensitivity: 1.35,
      spectralFloorDb: -28,
      frequencySmoothing: 2,
      temporalSmoothing: 0.91,
      transientSuppression: 35,
      deReverb: 25,
      highPassHz: 85,
      lowPassHz: 16500,
      humFrequency: 'off',
      humNotchStrength: 70,
      gateEnabled: true,
      gateThresholdDb: -44,
      gateReductionDb: 18,
      voiceClarity: 40,
      deEsser: 25,
      normalizeLoudness: true,
      outputGainDb: 0,
      dryWetMix: 100,
    },
  },
  {
    id: 'heavy-fan-ac',
    name: 'Heavy Fan / AC',
    description: 'Strong broadband fan, AC, and steady background removal',
    settings: {
      reductionStrength: 88,
      sensitivity: 1.75,
      spectralFloorDb: -34,
      frequencySmoothing: 3,
      temporalSmoothing: 0.94,
      transientSuppression: 45,
      deReverb: 30,
      highPassHz: 115,
      lowPassHz: 14500,
      humFrequency: 50,
      humNotchStrength: 80,
      gateEnabled: true,
      gateThresholdDb: -40,
      gateReductionDb: 24,
      voiceClarity: 45,
      deEsser: 20,
      normalizeLoudness: true,
      outputGainDb: 0,
      dryWetMix: 100,
    },
  },
  {
    id: 'outdoor-wind',
    name: 'Outdoor / Street',
    description: 'Aggressive wind rumble cut, traffic reduction & tight gate',
    settings: {
      reductionStrength: 92,
      sensitivity: 1.9,
      spectralFloorDb: -34,
      frequencySmoothing: 3,
      temporalSmoothing: 0.9,
      transientSuppression: 75,
      deReverb: 20,
      highPassHz: 145,
      lowPassHz: 12000,
      humFrequency: 'off',
      humNotchStrength: 60,
      gateEnabled: true,
      gateThresholdDb: -36,
      gateReductionDb: 28,
      voiceClarity: 45,
      deEsser: 30,
      normalizeLoudness: true,
      outputGainDb: 1,
      dryWetMix: 100,
    },
  },
  {
    id: 'room-hiss',
    name: 'Room Echo & Hiss',
    description: 'Tames boxy room echo, mic preamp hiss & harsh sibilance',
    settings: {
      reductionStrength: 78,
      sensitivity: 1.5,
      spectralFloorDb: -30,
      frequencySmoothing: 2,
      temporalSmoothing: 0.93,
      transientSuppression: 50,
      deReverb: 65,
      highPassHz: 105,
      lowPassHz: 13500,
      humFrequency: 'off',
      humNotchStrength: 70,
      gateEnabled: true,
      gateThresholdDb: -40,
      gateReductionDb: 22,
      voiceClarity: 48,
      deEsser: 45,
      normalizeLoudness: true,
      outputGainDb: 0,
      dryWetMix: 96,
    },
  },
  {
    id: 'gentle-natural',
    name: 'Gentle Natural',
    description: 'Light noise lift preserving maximum natural vocal texture',
    settings: {
      reductionStrength: 45,
      sensitivity: 1.1,
      spectralFloorDb: -22,
      frequencySmoothing: 2,
      temporalSmoothing: 0.92,
      transientSuppression: 20,
      deReverb: 15,
      highPassHz: 65,
      lowPassHz: 18500,
      humFrequency: 'off',
      humNotchStrength: 50,
      gateEnabled: false,
      gateThresholdDb: -50,
      gateReductionDb: 12,
      voiceClarity: 20,
      deEsser: 10,
      normalizeLoudness: false,
      outputGainDb: 0,
      dryWetMix: 88,
    },
  },
  {
    id: 'hum-50hz-fix',
    name: '50Hz Hum Fix',
    description: 'Removes Sri Lanka / EU 50Hz power buzz & harmonics',
    settings: {
      reductionStrength: 62,
      sensitivity: 1.25,
      spectralFloorDb: -26,
      frequencySmoothing: 2,
      temporalSmoothing: 0.92,
      transientSuppression: 25,
      deReverb: 20,
      highPassHz: 75,
      lowPassHz: 16500,
      humFrequency: 50,
      humNotchStrength: 95,
      gateEnabled: true,
      gateThresholdDb: -46,
      gateReductionDb: 16,
      voiceClarity: 30,
      deEsser: 15,
      normalizeLoudness: true,
      outputGainDb: 0,
      dryWetMix: 100,
    },
  },
];

export interface NoiseReductionBandStat {
  label: string;
  rangeHz: string;
  avgReductionDb: number;
}

export interface NoiseReductionAnalysis {
  originalNoiseFloorDb: number;
  cleanedNoiseFloorDb: number;
  estimatedSnrGainDb: number;
  peakLevelDb: number;
  bandStats: NoiseReductionBandStat[];
  usedManualNoisePrint: boolean;
}

export interface NoiseReductionResult {
  cleanedBuffer: AudioBuffer;
  analysis: NoiseReductionAnalysis;
  originalPeaks: Float32Array;
  cleanedPeaks: Float32Array;
}
