'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  drawVideoCover,
  getDepthSegmenter,
  renderForegroundCutout,
  subscribeDepthModelStatus,
  type DepthModelStatus,
} from '@/lib/depthSegmentation';

interface DepthForegroundLayerProps {
  videoUrl: string;
  threshold?: number;
}

/**
 * Renders the AI-segmented foreground subject (person/hair/body) on top of the
 * subtitle layer so captions naturally tuck BEHIND the subject (Depth Caption effect).
 */
const DepthForegroundLayer: React.FC<DepthForegroundLayerProps> = ({
  videoUrl,
  threshold = 0.45,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();

  const outputCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hiddenVideoRef = useRef<HTMLVideoElement | null>(null);
  const busyRef = useRef(false);
  const latestTargetRef = useRef<{ timeSec: number; threshold: number }>({
    timeSec: 0,
    threshold,
  });
  const lastRenderedKeyRef = useRef<string>('');
  const [modelStatus, setModelStatus] = useState<DepthModelStatus>('idle');

  // Keep preview segmentation resolution crisp yet fast (~540px short edge)
  const previewScale = Math.min(1, 540 / Math.min(width, height));
  const canvasW = Math.max(128, Math.round((width * previewScale) / 2) * 2);
  const canvasH = Math.max(128, Math.round((height * previewScale) / 2) * 2);

  latestTargetRef.current = {
    timeSec: frame / fps,
    threshold,
  };

  useEffect(() => {
    return subscribeDepthModelStatus((status) => {
      setModelStatus(status);
    });
  }, []);

  // Create/manage hidden video element synced to the uploaded blob URL
  useEffect(() => {
    if (!videoUrl) return;

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.src = videoUrl;
    video.load();
    hiddenVideoRef.current = video;
    lastRenderedKeyRef.current = '';

    // Pre-warm the AI segmentation model right away
    void getDepthSegmenter().catch(() => undefined);

    return () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
      if (hiddenVideoRef.current === video) {
        hiddenVideoRef.current = null;
      }
    };
  }, [videoUrl]);

  useEffect(() => {
    if (!videoUrl) return;

    let cancelled = false;

    const processLatestFrame = async () => {
      if (busyRef.current) return;
      busyRef.current = true;

      try {
        const segmenter = await getDepthSegmenter();
        if (cancelled) return;

        // Loop once more if a newer frame arrived while we were segmenting
        for (let pass = 0; pass < 4; pass++) {
          if (cancelled) break;
          const video = hiddenVideoRef.current;
          const outCanvas = outputCanvasRef.current;
          if (!video || !outCanvas) break;

          const { timeSec, threshold: thresh } = latestTargetRef.current;
          const quantizedTime = Math.round(timeSec * 30) / 30;
          const renderKey = `${quantizedTime.toFixed(3)}|${thresh.toFixed(2)}|${canvasW}x${canvasH}`;
          if (lastRenderedKeyRef.current === renderKey) break;

          // Wait for metadata if needed
          if (video.readyState < 2) {
            await new Promise<void>((resolve) => {
              const done = () => {
                video.removeEventListener('loadeddata', done);
                resolve();
              };
              video.addEventListener('loadeddata', done, { once: true });
              window.setTimeout(done, 400);
            });
          }
          if (cancelled || video.readyState < 2) break;

          const safeTarget = Math.max(
            0,
            Math.min(
              timeSec,
              Number.isFinite(video.duration) && video.duration > 0.02
                ? video.duration - 0.01
                : timeSec
            )
          );

          if (Math.abs(video.currentTime - safeTarget) > 0.02) {
            await new Promise<void>((resolve) => {
              let settled = false;
              const finish = () => {
                if (settled) return;
                settled = true;
                video.removeEventListener('seeked', finish);
                resolve();
              };
              video.addEventListener('seeked', finish, { once: true });
              window.setTimeout(finish, 250);
              try {
                video.currentTime = safeTarget;
              } catch {
                finish();
              }
            });
          }

          if (cancelled) break;

          if (!sourceCanvasRef.current) {
            sourceCanvasRef.current = document.createElement('canvas');
          }
          const srcCanvas = sourceCanvasRef.current;
          if (srcCanvas.width !== canvasW || srcCanvas.height !== canvasH) {
            srcCanvas.width = canvasW;
            srcCanvas.height = canvasH;
          }
          if (outCanvas.width !== canvasW || outCanvas.height !== canvasH) {
            outCanvas.width = canvasW;
            outCanvas.height = canvasH;
          }

          const srcCtx = srcCanvas.getContext('2d');
          if (!srcCtx) break;

          const drew = drawVideoCover(srcCtx, video, canvasW, canvasH);
          if (drew) {
            renderForegroundCutout(segmenter, srcCanvas, outCanvas, thresh);
            lastRenderedKeyRef.current = renderKey;
          }

          // Check if a newer frame came in while we processed
          const newestTime =
            Math.round(latestTargetRef.current.timeSec * 30) / 30;
          const newestKey = `${newestTime.toFixed(3)}|${latestTargetRef.current.threshold.toFixed(2)}|${canvasW}x${canvasH}`;
          if (newestKey === renderKey) break;
        }
      } catch {
        // Handled via subscribeDepthModelStatus
      } finally {
        busyRef.current = false;
      }
    };

    void processLatestFrame();

    return () => {
      cancelled = true;
    };
  }, [frame, fps, videoUrl, threshold, canvasW, canvasH]);

  return (
    <AbsoluteFill style={{ pointerEvents: 'none', zIndex: 20 }}>
      <canvas
        ref={outputCanvasRef}
        width={canvasW}
        height={canvasH}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
        }}
      />
      {modelStatus === 'loading' && (
        <div
          style={{
            position: 'absolute',
            top: 28,
            right: 28,
            backgroundColor: 'rgba(15, 15, 20, 0.78)',
            color: '#d6d1ff',
            border: '1px solid rgba(108, 92, 231, 0.5)',
            borderRadius: 999,
            padding: '10px 22px',
            fontSize: 22,
            fontFamily: 'system-ui, sans-serif',
            fontWeight: 600,
          }}
        >
          Loading AI Depth Mask…
        </div>
      )}
    </AbsoluteFill>
  );
};

export default DepthForegroundLayer;
