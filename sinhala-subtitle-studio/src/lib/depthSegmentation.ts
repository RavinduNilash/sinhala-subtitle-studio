import type { ImageSegmenter } from '@mediapipe/tasks-vision';

export type DepthModelStatus = 'idle' | 'loading' | 'ready' | 'error';

const LOCAL_WASM_BASE = '/api/mediapipe-wasm';
const CDN_WASM_BASE =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';

const MULTICLASS_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';
const SELFIE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

let segmenterInstance: ImageSegmenter | null = null;
let segmenterPromise: Promise<ImageSegmenter> | null = null;
let currentStatus: DepthModelStatus = 'idle';
let lastError: string | null = null;

const statusListeners = new Set<
  (status: DepthModelStatus, error: string | null) => void
>();

function setStatus(status: DepthModelStatus, error: string | null = null) {
  currentStatus = status;
  lastError = error;
  statusListeners.forEach((fn) => fn(status, error));
}

export function getDepthModelStatus(): {
  status: DepthModelStatus;
  error: string | null;
} {
  return { status: currentStatus, error: lastError };
}

export function subscribeDepthModelStatus(
  listener: (status: DepthModelStatus, error: string | null) => void
): () => void {
  statusListeners.add(listener);
  listener(currentStatus, lastError);
  return () => {
    statusListeners.delete(listener);
  };
}

async function createSegmenter(): Promise<ImageSegmenter> {
  const { FilesetResolver, ImageSegmenter: MPImageSegmenter } = await import(
    '@mediapipe/tasks-vision'
  );

  let vision;
  try {
    vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_BASE);
  } catch {
    vision = await FilesetResolver.forVisionTasks(CDN_WASM_BASE);
  }

  const attempts: Array<{ modelUrl: string; delegate: 'GPU' | 'CPU' }> = [
    { modelUrl: MULTICLASS_MODEL_URL, delegate: 'GPU' },
    { modelUrl: MULTICLASS_MODEL_URL, delegate: 'CPU' },
    { modelUrl: SELFIE_MODEL_URL, delegate: 'GPU' },
    { modelUrl: SELFIE_MODEL_URL, delegate: 'CPU' },
  ];

  let err: unknown = null;
  for (const attempt of attempts) {
    try {
      const seg = await MPImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: attempt.modelUrl,
          delegate: attempt.delegate,
        },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
      return seg;
    } catch (e) {
      err = e;
    }
  }

  throw err instanceof Error
    ? err
    : new Error('Failed to initialize AI Depth segmentation model.');
}

/**
 * Lazily initializes and returns the singleton MediaPipe ImageSegmenter.
 */
export async function getDepthSegmenter(): Promise<ImageSegmenter> {
  if (segmenterInstance) return segmenterInstance;
  if (segmenterPromise) return segmenterPromise;

  setStatus('loading', null);
  segmenterPromise = createSegmenter()
    .then((seg) => {
      segmenterInstance = seg;
      setStatus('ready', null);
      return seg;
    })
    .catch((err) => {
      segmenterPromise = null;
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not load AI Depth segmentation model.';
      setStatus('error', msg);
      throw err;
    });

  return segmenterPromise;
}

/**
 * Draws an HTMLVideoElement onto a 2D canvas using exact object-fit: cover cropping.
 */
export function drawVideoCover(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number
): boolean {
  if (video.videoWidth <= 0 || video.videoHeight <= 0 || video.readyState < 2) {
    return false;
  }

  const srcRatio = video.videoWidth / video.videoHeight;
  const dstRatio = width / height;
  let sx = 0;
  let sy = 0;
  let sw = video.videoWidth;
  let sh = video.videoHeight;

  if (srcRatio > dstRatio) {
    sw = video.videoHeight * dstRatio;
    sx = (video.videoWidth - sw) / 2;
  } else {
    sh = video.videoWidth / dstRatio;
    sy = (video.videoHeight - sh) / 2;
  }

  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, width, height);
  return true;
}

// Reusable scratch canvas for building the alpha mask per call
let sharedMaskCanvas: HTMLCanvasElement | null = null;
let sharedMaskImageData: ImageData | null = null;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Segments the foreground person/subject from `sourceCanvas` and draws ONLY the
 * feathered foreground cutout onto `outputCanvas` (transparent background).
 * Drawing `outputCanvas` above the caption layer produces the Depth Caption effect.
 */
export function renderForegroundCutout(
  segmenter: ImageSegmenter,
  sourceCanvas: HTMLCanvasElement,
  outputCanvas: HTMLCanvasElement,
  threshold = 0.45
): boolean {
  const outCtx = outputCanvas.getContext('2d');
  if (!outCtx) return false;

  const result = segmenter.segment(sourceCanvas);
  try {
    const masks = result.confidenceMasks;
    if (!masks || masks.length === 0) return false;

    const primaryMask = masks[0];
    const maskW = primaryMask.width;
    const maskH = primaryMask.height;
    const floatData = primaryMask.getAsFloat32Array();
    // Multiclass & 2-class selfie models put Background at index 0 -> foreground = 1 - mask[0].
    // Single-mask selfie models output foreground probability directly at index 0.
    const isBackgroundIndexZero = masks.length >= 2;

    if (!sharedMaskCanvas) {
      sharedMaskCanvas = document.createElement('canvas');
    }
    if (sharedMaskCanvas.width !== maskW || sharedMaskCanvas.height !== maskH) {
      sharedMaskCanvas.width = maskW;
      sharedMaskCanvas.height = maskH;
      sharedMaskImageData = null;
    }

    const maskCtx = sharedMaskCanvas.getContext('2d');
    if (!maskCtx) return false;

    if (!sharedMaskImageData) {
      sharedMaskImageData = maskCtx.createImageData(maskW, maskH);
    }

    const rgba = sharedMaskImageData.data;
    const clampedThresh = Math.max(0.15, Math.min(0.85, threshold));
    const feather = 0.14;
    const low = Math.max(0, clampedThresh - feather);
    const high = Math.min(1, clampedThresh + feather);

    const pixelCount = maskW * maskH;
    for (let i = 0; i < pixelCount; i++) {
      const raw = floatData[i];
      const fgProb = isBackgroundIndexZero ? 1 - raw : raw;
      const alpha = Math.round(smoothstep(low, high, fgProb) * 255);
      const idx = i * 4;
      rgba[idx] = 255;
      rgba[idx + 1] = 255;
      rgba[idx + 2] = 255;
      rgba[idx + 3] = alpha;
    }

    maskCtx.putImageData(sharedMaskImageData, 0, 0);

    const outW = outputCanvas.width;
    const outH = outputCanvas.height;

    outCtx.save();
    outCtx.clearRect(0, 0, outW, outH);
    outCtx.globalCompositeOperation = 'source-over';
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(sourceCanvas, 0, 0, outW, outH);

    // Apply feathered subject mask using destination-in compositing
    outCtx.globalCompositeOperation = 'destination-in';
    const blurPx = Math.max(1, Math.round(Math.min(outW, outH) * 0.0022));
    outCtx.filter = `blur(${blurPx}px)`;
    outCtx.drawImage(sharedMaskCanvas, 0, 0, outW, outH);
    outCtx.restore();

    return true;
  } finally {
    result.close();
  }
}
