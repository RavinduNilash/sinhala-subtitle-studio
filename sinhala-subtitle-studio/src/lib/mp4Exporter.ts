import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import {
  ASPECT_DIMENSIONS,
  computeBottomFadeAlpha,
  type BottomFadeConfig,
  type CaptionLine,
  type VideoProject,
  type WordToken,
} from '@/types/caption';
import {
  getDepthSegmenter,
  renderForegroundCutout,
} from '@/lib/depthSegmentation';
import { resolveEffectivePreset } from '@/lib/captionStyleEngine';
import { drawStyledCaptionLine } from '@/lib/styledCanvasRenderer';
import { drawBilingualCaptionLine } from '@/lib/bilingualCanvasRenderer';
import { drawMixedWordCaptionLine } from '@/lib/mixedWordCanvasRenderer';
import { containsSinhala } from '@/lib/sinhalaTextUtils';
import {
  getCustomWordBoxPadding,
  lineHasMixedWordStyles,
  resolveWordFontSize,
} from '@/lib/wordStyleUtils';
import {
  demuxMp4VideoTrack,
  StreamingSampleReader,
  type DemuxedVideoTrack,
} from '@/lib/mp4Demuxer';

export type ExportQuality = '2160p' | '1080p' | '720p';

export type ExportFps = 24 | 25 | 30 | 50 | 60;

export type ExportBitratePreset = 'balanced' | 'high' | 'ultra';

export interface Mp4ExportProgress {
  percent: number;
  stage: string;
}

export interface ExportMp4Options {
  project: VideoProject;
  uploadedFile: File | null;
  overrideAudioBuffer?: AudioBuffer | null;
  quality?: ExportQuality;
  fps?: ExportFps;
  bitratePreset?: ExportBitratePreset;
  signal?: AbortSignal;
  onProgress?: (progress: Mp4ExportProgress) => void;
}

export function getExportResolutionScale(quality: ExportQuality): number {
  if (quality === '2160p') return 2;
  if (quality === '720p') return 2 / 3;
  return 1;
}

export function computeExportBitrate(
  width: number,
  height: number,
  fps: number,
  bitratePreset: ExportBitratePreset = 'high'
): number {
  // Base bits-per-pixel-per-frame tuned for crisp H.264 WebCodecs output with burned-in text
  const presetMultiplier =
    bitratePreset === 'ultra' ? 1.45 : bitratePreset === 'balanced' ? 0.72 : 1.0;
  // ~16 Mbps at 1080x1920@30fps (High), ~26 Mbps at 1080p@60fps, ~42 Mbps at 4K@30fps
  const pixelsPerSec = width * height * fps;
  const referencePps = 1920 * 1080 * 30;
  const scaled = 16_000_000 * Math.pow(pixelsPerSec / referencePps, 0.78) * presetMultiplier;
  return Math.round(clamp(scaled, 4_000_000, 65_000_000));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

/** Smooth spring-like overshoot curve for Canvas rendering */
function springCurve(elapsedSec: number): number {
  if (elapsedSec <= 0) return 0;
  if (elapsedSec >= 0.45) return 1;
  const damping = 10;
  const freq = 22;
  const val = 1 - Math.exp(-damping * elapsedSec) * Math.cos(freq * elapsedSec);
  return clamp(val, 0, 1.2);
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(0, 0, 0, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Draws the smooth multi-stop bottom-up color fading layer behind captions
 * (1:1 parity with SinhalaCaptionComposition).
 */
function drawBottomFadeOverlay(
  ctx: CanvasRenderingContext2D,
  bottomFade: BottomFadeConfig | undefined,
  currentSec: number,
  width: number,
  height: number
): void {
  const peak = computeBottomFadeAlpha(bottomFade, currentSec);
  if (!bottomFade?.enabled || peak <= 0.002) return;
  const pct = clamp(bottomFade.heightPercent, 15, 85);
  const fadeHeight = (height * pct) / 100;
  const topY = height - fadeHeight;

  ctx.save();
  const grad = ctx.createLinearGradient(0, height, 0, topY);
  grad.addColorStop(0, hexToRgba(bottomFade.color, peak));
  grad.addColorStop(0.22, hexToRgba(bottomFade.color, peak * 0.92));
  grad.addColorStop(0.44, hexToRgba(bottomFade.color, peak * 0.68));
  grad.addColorStop(0.66, hexToRgba(bottomFade.color, peak * 0.36));
  grad.addColorStop(0.84, hexToRgba(bottomFade.color, peak * 0.12));
  grad.addColorStop(1, hexToRgba(bottomFade.color, 0));
  ctx.fillStyle = grad;
  ctx.fillRect(0, topY, width, fadeHeight);
  ctx.restore();
}

/** Draw background video with object-fit: cover, or studio gradient fallback */
function drawVideoOrBackdrop(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement | null,
  width: number,
  height: number
): void {
  if (video && video.videoWidth > 0 && video.videoHeight > 0) {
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
    return;
  }

  // Fallback gradient canvas when exporting without uploaded video
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#1a1a2e');
  grad.addColorStop(0.5, '#16213e');
  grad.addColorStop(1, '#0f3460');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
}

interface MeasuredWord {
  word: WordToken;
  index: number;
  width: number;
  displayText?: string;
  wordFontStr?: string;
  wordFontSize?: number;
  customPadX?: number;
  customPadY?: number;
}

function splitWordsIntoTiers(words: WordToken[]): {
  topWords: WordToken[];
  accentWords: WordToken[];
} {
  if (words.length <= 1) {
    return { topWords: [], accentWords: words };
  }
  const splitAt =
    words.length <= 3 ? words.length - 1 : Math.ceil(words.length / 2);
  return {
    topWords: words.slice(0, splitAt),
    accentWords: words.slice(splitAt),
  };
}

function setCanvasLetterSpacing(
  ctx: CanvasRenderingContext2D,
  px: number
): void {
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
      `${px}px`;
  }
}

/**
 * Dedicated Canvas 2D renderer for two-tier modern presets:
 * - 'neonSplit' ("reach the" white bold + "unlimited" giant slanted neon glow)
 * - 'editorialSerif' ("Start with" upright white serif + "an idea" golden italic serif / "Creative")
 */
function drawTieredCaptionLine(
  ctx: CanvasRenderingContext2D,
  line: CaptionLine,
  currentSec: number,
  canvasWidth: number,
  canvasHeight: number,
  scaleFactor: number
): void {
  const isNeon = line.preset === 'neonSplit';
  const baseFontSize = Math.round(line.fontSize * scaleFactor);
  const strokeWidth = (line.strokeWidth ?? 0) * scaleFactor;
  const shadowEnabled = line.shadowEnabled ?? true;
  const bgOpacity = line.backgroundOpacity ?? 0;
  const bgColor = line.backgroundColor ?? '#000000';
  const align = line.textAlign ?? 'center';
  const letterSpacingPx = (line.letterSpacing ?? 0) * scaleFactor;
  const lineSpacing = line.lineSpacing ?? 1.08;
  const wordSpacingEm = line.wordSpacing ?? 0.34;
  const sideMargin = canvasWidth * 0.06;
  const maxContentWidth =
    canvasWidth - sideMargin * 2 - (bgOpacity > 0 ? 52 * scaleFactor : 0);

  const { topWords, accentWords } = splitWordsIntoTiers(line.words);
  const isSingleWordHeadline = !isNeon && line.words.length === 1;

  const topFontSize = isNeon ? Math.round(baseFontSize * 0.78) : baseFontSize;
  const accentFontSize = isNeon
    ? Math.round(baseFontSize * 1.24)
    : isSingleWordHeadline
      ? baseFontSize
      : Math.round(baseFontSize * 1.04);

  const topFontStr = isNeon
    ? `800 ${topFontSize}px "Montserrat", "${line.fontFamily}", "Noto Sans Sinhala", sans-serif`
    : `600 ${topFontSize}px "Playfair Display", "${line.fontFamily}", "Abhaya Libre", "Noto Serif Sinhala", Georgia, serif`;

  const accentFontStr = isNeon
    ? `800 ${accentFontSize}px "Montserrat", "${line.fontFamily}", "Noto Sans Sinhala", sans-serif`
    : `italic 600 ${accentFontSize}px "Playfair Display", "${line.fontFamily}", "Abhaya Libre", "Noto Serif Sinhala", Georgia, serif`;

  const measureTierRows = (
    tierWords: WordToken[],
    fontStr: string,
    tierFontSize: number,
    gapEm: number
  ) => {
    ctx.font = fontStr;
    setCanvasLetterSpacing(ctx, letterSpacingPx);
    const gap = Math.max(0, Math.round(tierFontSize * gapEm));
    const rows: MeasuredWord[][] = [];
    let row: MeasuredWord[] = [];
    let rowW = 0;

    tierWords.forEach((word, idx) => {
      const w = ctx.measureText(word.text).width;
      const item: MeasuredWord = { word, index: idx, width: w };
      if (line.wordLayout === 'vertical') {
        rows.push([item]);
        return;
      }
      const added = row.length === 0 ? w : gap + w;
      if (row.length > 0 && rowW + added > maxContentWidth) {
        rows.push(row);
        row = [item];
        rowW = w;
      } else {
        row.push(item);
        rowW += added;
      }
    });
    if (row.length > 0) rows.push(row);

    const rowWidths = rows.map(
      (r) =>
        r.reduce((s, it) => s + it.width, 0) + Math.max(0, r.length - 1) * gap
    );
    const rowH = Math.round(tierFontSize * 1.08);
    return { rows, rowWidths, gap, rowH };
  };

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const topLayout =
    topWords.length > 0
      ? measureTierRows(topWords, topFontStr, topFontSize, wordSpacingEm)
      : null;
  const accentLayout =
    accentWords.length > 0
      ? measureTierRows(
          accentWords,
          accentFontStr,
          accentFontSize,
          isNeon ? wordSpacingEm * 0.9 : wordSpacingEm
        )
      : null;

  const tierGap =
    topLayout && accentLayout
      ? isNeon
        ? Math.max(
            -Math.round(baseFontSize * 0.12),
            Math.round(baseFontSize * (lineSpacing - 1.12))
          )
        : Math.max(0, Math.round(baseFontSize * Math.max(0, lineSpacing - 1.02)))
      : 0;

  const topHeight = topLayout ? topLayout.rows.length * topLayout.rowH : 0;
  const accentHeight = accentLayout
    ? accentLayout.rows.length * accentLayout.rowH
    : 0;
  const totalHeight = topHeight + tierGap + accentHeight;
  const maxWidth = Math.max(
    ...(topLayout?.rowWidths ?? [0]),
    ...(accentLayout?.rowWidths ?? [0])
  );

  const bgPadX = bgOpacity > 0 ? 26 * scaleFactor : 0;
  const bgPadY = bgOpacity > 0 ? 14 * scaleFactor : 0;
  const boxWidth = maxWidth + bgPadX * 2;
  const boxHeight = totalHeight + bgPadY * 2;

  const bottomY = canvasHeight * (1 - line.yOffsetPercent / 100);
  const boxTopY = bottomY - boxHeight;

  let boxLeftX = (canvasWidth - boxWidth) / 2;
  if (align === 'left') boxLeftX = sideMargin;
  if (align === 'right') boxLeftX = canvasWidth - sideMargin - boxWidth;

  const lineElapsed = Math.max(
    0,
    currentSec - (line.words[0]?.startSec ?? line.startSec)
  );
  const entrance = isNeon
    ? clamp(lineElapsed / 0.16, 0, 1)
    : easeOutCubic(lineElapsed / 0.26);
  const entranceSlideY = isNeon ? 0 : (1 - entrance) * 14 * scaleFactor;

  ctx.globalAlpha = entrance;

  if (bgOpacity > 0) {
    ctx.save();
    ctx.fillStyle = hexToRgba(bgColor, bgOpacity);
    drawRoundedRect(
      ctx,
      boxLeftX,
      boxTopY + entranceSlideY,
      boxWidth,
      boxHeight,
      18 * scaleFactor
    );
    ctx.fill();
    ctx.restore();
  }

  let currentY = boxTopY + bgPadY + entranceSlideY;

  // Draw Top Tier
  if (topLayout) {
    ctx.font = topFontStr;
    setCanvasLetterSpacing(ctx, letterSpacingPx);
    topLayout.rows.forEach((row, rIdx) => {
      const rw = topLayout.rowWidths[rIdx];
      let cursorX = boxLeftX + bgPadX + (maxWidth - rw) / 2;
      if (align === 'left') cursorX = boxLeftX + bgPadX;
      if (align === 'right') cursorX = boxLeftX + bgPadX + (maxWidth - rw);
      const centerY = currentY + rIdx * topLayout.rowH + topLayout.rowH / 2;

      for (const item of row) {
        const isActive =
          currentSec >= item.word.startSec && currentSec < item.word.endSec;
        const elapsed = Math.max(0, currentSec - item.word.startSec);
        const scale = isActive
          ? isNeon
            ? 1 + 0.05 * springCurve(elapsed)
            : 1.03
          : 1;

        ctx.save();
        ctx.translate(cursorX + item.width / 2, centerY);
        ctx.scale(scale, scale);

        if (shadowEnabled) {
          ctx.shadowColor = 'rgba(0,0,0,0.6)';
          ctx.shadowBlur = 16 * scaleFactor;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 4 * scaleFactor;
        }

        if (strokeWidth > 0) {
          ctx.strokeStyle = line.strokeColor;
          ctx.lineWidth = strokeWidth * 2;
          ctx.strokeText(item.word.text, -item.width / 2, 0);
        }

        ctx.fillStyle = line.textColor;
        ctx.fillText(item.word.text, -item.width / 2, 0);
        ctx.restore();

        cursorX += item.width + topLayout.gap;
      }
    });
    currentY += topHeight + tierGap;
  }

  // Draw Accent / Bottom Tier
  if (accentLayout) {
    ctx.font = accentFontStr;
    setCanvasLetterSpacing(ctx, letterSpacingPx);
    const accentColor = isSingleWordHeadline
      ? line.textColor
      : line.highlightColor;
    const hasWarmAccent =
      !isSingleWordHeadline &&
      line.highlightColor.toLowerCase() !== line.textColor.toLowerCase();

    accentLayout.rows.forEach((row, rIdx) => {
      const rw = accentLayout.rowWidths[rIdx];
      let cursorX = boxLeftX + bgPadX + (maxWidth - rw) / 2;
      if (align === 'left') cursorX = boxLeftX + bgPadX;
      if (align === 'right') cursorX = boxLeftX + bgPadX + (maxWidth - rw);
      const centerY =
        currentY + rIdx * accentLayout.rowH + accentLayout.rowH / 2;

      for (const item of row) {
        const isActive =
          currentSec >= item.word.startSec && currentSec < item.word.endSec;
        const elapsed = Math.max(0, currentSec - item.word.startSec);
        const scale = isActive
          ? isNeon
            ? 1 + 0.06 * springCurve(elapsed)
            : 1.04
          : 1;
        const skew = isNeon ? -0.16 : 0;

        ctx.save();
        ctx.translate(cursorX + item.width / 2, centerY);
        if (skew !== 0) {
          ctx.transform(scale, 0, skew * scale, scale, 0, 0);
        } else {
          ctx.scale(scale, scale);
        }

        if (isNeon) {
          const glowPower = isActive ? 1.18 : 0.9;
          // 1. Wide soft translucent ambient aura behind the text
          ctx.save();
          ctx.shadowColor = hexToRgba(accentColor, 0.28);
          ctx.shadowBlur = 36 * glowPower * scaleFactor;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
          ctx.fillStyle = accentColor;
          ctx.fillText(item.word.text, -item.width / 2, 0);
          ctx.restore();

          // 2. Tighter soft translucent neon bloom
          ctx.save();
          ctx.shadowColor = hexToRgba(accentColor, 0.48);
          ctx.shadowBlur = 14 * glowPower * scaleFactor;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
          ctx.fillStyle = accentColor;
          ctx.fillText(item.word.text, -item.width / 2, 0);
          ctx.restore();

          // 3. Crisp dark edge separation so letter counters stay sharp
          if (shadowEnabled) {
            ctx.shadowColor = 'rgba(0,0,0,0.88)';
            ctx.shadowBlur = 5 * scaleFactor;
            ctx.shadowOffsetX = 0;
            ctx.shadowOffsetY = 2 * scaleFactor;
          }
        } else if (hasWarmAccent) {
          ctx.shadowColor = hexToRgba(accentColor, 0.45);
          ctx.shadowBlur = 16 * scaleFactor;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 2 * scaleFactor;
        } else if (shadowEnabled) {
          ctx.shadowColor = 'rgba(0,0,0,0.45)';
          ctx.shadowBlur = 18 * scaleFactor;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 5 * scaleFactor;
        }

        if (strokeWidth > 0) {
          ctx.strokeStyle = line.strokeColor;
          ctx.lineWidth = strokeWidth * 2;
          ctx.strokeText(item.word.text, -item.width / 2, 0);
        }

        // Crisp clean fill on top without shadow bleed
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = accentColor;
        ctx.fillText(item.word.text, -item.width / 2, 0);
        ctx.restore();

        cursorX += item.width + accentLayout.gap;
      }
    });
  }

  ctx.restore();
}

/**
 * Draw active Sinhala caption line onto Canvas 2D.
 * Strictly renders whole words (`WordToken`) so Sinhala vowel signs (පිල්ලම්)
 * and conjuncts (බැඳි අකුරු) stay shaped accurately by the browser's text engine.
 */
function drawCaptionLine(
  ctx: CanvasRenderingContext2D,
  line: CaptionLine,
  currentSec: number,
  canvasWidth: number,
  canvasHeight: number,
  scaleFactor: number
): void {
  if (line.words.length === 0) return;

  if (lineHasMixedWordStyles(line)) {
    drawMixedWordCaptionLine(ctx, line, currentSec, canvasWidth, canvasHeight);
    return;
  }

  if (line.bilingualAnimation) {
    drawBilingualCaptionLine(ctx, line, currentSec, canvasWidth, canvasHeight);
    return;
  }

  const styledPreset = resolveEffectivePreset(line);
  if (styledPreset) {
    drawStyledCaptionLine(
      ctx,
      line,
      styledPreset,
      currentSec,
      canvasWidth,
      canvasHeight
    );
    return;
  }

  if (line.preset === 'neonSplit' || line.preset === 'editorialSerif') {
    drawTieredCaptionLine(
      ctx,
      line,
      currentSec,
      canvasWidth,
      canvasHeight,
      scaleFactor
    );
    return;
  }

  const isHandwritten = line.preset === 'handwritten';
  const isMonoBox = line.preset === 'monoBox';
  const fontSize = Math.round(
    line.fontSize * (isHandwritten ? 1.08 : 1) * scaleFactor
  );
  const strokeWidth = (line.strokeWidth ?? (isHandwritten || isMonoBox ? 0 : 2)) * scaleFactor;
  const shadowEnabled = line.shadowEnabled ?? !isMonoBox;
  const bgOpacity = isMonoBox
    ? (line.backgroundOpacity ?? 0) > 0
      ? (line.backgroundOpacity ?? 1)
      : 1
    : (line.backgroundOpacity ?? 0);
  const bgColor = isMonoBox
    ? (line.backgroundOpacity ?? 0) > 0
      ? (line.backgroundColor ?? '#FFFFFF')
      : '#FFFFFF'
    : (line.backgroundColor ?? '#000000');
  const align = line.textAlign ?? 'center';
  const hasSinhalaWords =
    (line.sinhalaGuard ?? true) &&
    line.words.some((w) => containsSinhala(w.text));
  const defaultTracking = isMonoBox ? 4 : isHandwritten ? 3 : 0;
  const letterSpacingPx = hasSinhalaWords
    ? 0
    : ((line.letterSpacing ?? 0) !== 0
        ? (line.letterSpacing ?? 0)
        : defaultTracking) * scaleFactor;
  const lineSpacing = hasSinhalaWords
    ? Math.max(1.35, line.lineSpacing ?? 1.35)
    : (line.lineSpacing ?? 1.25);

  ctx.save();
  if (isHandwritten) {
    ctx.font = `italic 700 ${fontSize}px "Caveat", "${line.fontFamily}", "Maname", "Noto Sans Sinhala", cursive`;
  } else if (isMonoBox) {
    ctx.font = `500 ${fontSize}px "Space Mono", "${line.fontFamily}", "Yaldevi", "Noto Sans Sinhala", monospace`;
  } else {
    ctx.font = `700 ${fontSize}px "${line.fontFamily}", "Noto Sans Sinhala", sans-serif`;
  }
  setCanvasLetterSpacing(ctx, letterSpacingPx);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const isPillPreset = line.preset === 'box';
  const baseWordSpacingEm = line.wordSpacing ?? 0.35;
  const extraEm =
    line.preset === 'bounce'
      ? 0.08
      : line.preset === 'monoBox'
        ? 0.08
        : line.preset === 'handwritten'
          ? 0.06
          : line.preset === 'wave'
            ? 0.06
            : line.preset === 'glow'
              ? 0.05
              : line.preset === 'box'
                ? 0.04
                : line.preset === 'typewriter'
                  ? 0.04
                  : 0;
  const wordGap = Math.max(
    0,
    Math.round(fontSize * (baseWordSpacingEm + extraEm) + strokeWidth * 1.5)
  );
  const pillPadX = isPillPreset ? fontSize * 0.22 : 0;
  const pillPadY = isPillPreset ? fontSize * 0.12 : 0;
  const sideMargin = canvasWidth * 0.06;
  const bgPadX = isMonoBox
    ? Math.round(fontSize * 0.95)
    : bgOpacity > 0
      ? 26 * scaleFactor
      : 0;
  const bgPadY = isMonoBox
    ? Math.round(fontSize * 0.44)
    : bgOpacity > 0
      ? 14 * scaleFactor
      : 0;
  const maxContentWidth = canvasWidth - sideMargin * 2 - bgPadX * 2;

  // Measure every whole word (honoring any per-word style override) and wrap into rows
  const baseFontStr = ctx.font;
  const measured: MeasuredWord[] = line.words.map((word, index) => {
    const ws = word.style;
    const wordHasSi = (line.sinhalaGuard ?? true) && containsSinhala(word.text);
    const displayText =
      (isHandwritten || isMonoBox) && !wordHasSi
        ? word.text.toUpperCase()
        : word.text;
    const wFontSize = resolveWordFontSize(word, fontSize);
    const wItalic =
      ws?.italic !== undefined ? ws.italic : isHandwritten;
    const wWeight = ws?.fontWeight ?? (isMonoBox ? 500 : 700);
    const wFamily = ws?.fontFamily
      ? `"${ws.fontFamily}", "${line.fontFamily}", "Noto Sans Sinhala", sans-serif`
      : null;
    const wordFontStr =
      ws && (ws.fontFamily || ws.fontSizeScale || ws.fontWeight || ws.italic !== undefined)
        ? `${wItalic ? 'italic ' : ''}${wWeight} ${wFontSize}px ${wFamily ?? `"${line.fontFamily}", "Noto Sans Sinhala", sans-serif`}`
        : baseFontStr;
    ctx.font = wordFontStr;
    const customBox = ws?.bgColor
      ? getCustomWordBoxPadding(
          word,
          wFontSize,
          ws.fontFamily ?? line.fontFamily,
          scaleFactor,
          line.sinhalaGuard ?? true
        )
      : null;
    const extraPadX = customBox ? customBox.padX : pillPadX;
    const extraPadY = customBox
      ? Math.max(customBox.padTop, customBox.padBottom)
      : pillPadY;

    return {
      word,
      index,
      displayText,
      wordFontStr,
      wordFontSize: wFontSize,
      customPadX: extraPadX,
      customPadY: extraPadY,
      width: ctx.measureText(displayText).width + extraPadX * 2,
    };
  });
  ctx.font = baseFontStr;

  const rows: MeasuredWord[][] = [];
  if (line.wordLayout === 'vertical') {
    for (const item of measured) {
      rows.push([item]);
    }
  } else {
    let currentRow: MeasuredWord[] = [];
    let currentRowWidth = 0;

    for (const item of measured) {
      const addedWidth =
        currentRow.length === 0 ? item.width : wordGap + item.width;
      if (
        currentRow.length > 0 &&
        currentRowWidth + addedWidth > maxContentWidth
      ) {
        rows.push(currentRow);
        currentRow = [item];
        currentRowWidth = item.width;
      } else {
        currentRow.push(item);
        currentRowWidth += addedWidth;
      }
    }
    if (currentRow.length > 0) rows.push(currentRow);
  }

  const rowHeight = Math.max(
    Math.round(fontSize * 0.95),
    Math.round(fontSize * lineSpacing + strokeWidth * 1.5)
  );
  const totalTextHeight = rows.length * rowHeight;
  const rowWidths = rows.map(
    (row) =>
      row.reduce((sum, item) => sum + item.width, 0) +
      Math.max(0, row.length - 1) * wordGap
  );
  const maxRowWidth = Math.max(...rowWidths, 0);

  const boxWidth = maxRowWidth + bgPadX * 2;
  const boxHeight = totalTextHeight + bgPadY * 2;

  const bottomY = canvasHeight * (1 - line.yOffsetPercent / 100);
  const boxTopY = bottomY - boxHeight;

  let boxLeftX = (canvasWidth - boxWidth) / 2;
  if (align === 'left') boxLeftX = sideMargin;
  if (align === 'right') boxLeftX = canvasWidth - sideMargin - boxWidth;

  // Optional caption backdrop bar (sharp 0px rectangle for monoBox)
  if (bgOpacity > 0) {
    ctx.save();
    if (isMonoBox) {
      const lineElapsed = Math.max(
        0,
        currentSec - (line.words[0]?.startSec ?? line.startSec)
      );
      ctx.globalAlpha = clamp(lineElapsed / 0.14, 0, 1);
      if (shadowEnabled) {
        ctx.shadowColor = 'rgba(0,0,0,0.35)';
        ctx.shadowBlur = 30 * scaleFactor;
        ctx.shadowOffsetY = 10 * scaleFactor;
      }
      ctx.fillStyle = hexToRgba(bgColor, bgOpacity);
      ctx.fillRect(boxLeftX, boxTopY, boxWidth, boxHeight);
    } else {
      ctx.fillStyle = hexToRgba(bgColor, bgOpacity);
      drawRoundedRect(
        ctx,
        boxLeftX,
        boxTopY,
        boxWidth,
        boxHeight,
        18 * scaleFactor
      );
      ctx.fill();
    }
    ctx.restore();
  }

  // Render each row & each whole word
  rows.forEach((row, rowIdx) => {
    const rowWidth = rowWidths[rowIdx];
    let cursorX = boxLeftX + bgPadX + (maxRowWidth - rowWidth) / 2;
    if (align === 'left') cursorX = boxLeftX + bgPadX;
    if (align === 'right') cursorX = boxLeftX + bgPadX + (maxRowWidth - rowWidth);

    const rowCenterY = boxTopY + bgPadY + rowIdx * rowHeight + rowHeight / 2;

    for (const item of row) {
      const { word, index, width } = item;
      const textToDraw = item.displayText ?? word.text;
      const isActive =
        currentSec >= word.startSec && currentSec < word.endSec;
      const isPast = currentSec >= word.endSec;
      const hasAppeared = currentSec >= word.startSec;
      const elapsed = Math.max(0, currentSec - word.startSec);

      let opacity = 1;
      let scale = 1;
      let offsetX = 0;
      let offsetY = 0;
      let fillColor = line.textColor;
      let glowBlur = 0;
      let drawCursor = false;
      let karaokeProgress = 0;

      switch (line.preset) {
        case 'pop': {
          if (!hasAppeared) {
            opacity = 0;
            scale = 0;
          } else {
            opacity = clamp(elapsed / 0.13, 0, 1);
            scale = springCurve(elapsed);
          }
          fillColor = isActive ? line.highlightColor : line.textColor;
          break;
        }
        case 'karaoke': {
          const dur = Math.max(word.endSec - word.startSec, 0.001);
          karaokeProgress = isActive
            ? clamp((currentSec - word.startSec) / dur, 0, 1)
            : isPast
              ? 1
              : 0;
          fillColor = isActive || isPast ? line.highlightColor : line.textColor;
          break;
        }
        case 'box': {
          scale = isActive ? 1 + 0.08 * springCurve(elapsed) : 1;
          fillColor = line.textColor;
          break;
        }
        case 'bounce': {
          if (isActive) {
            const p = springCurve(elapsed);
            offsetY = (12 - 24 * p) * scaleFactor;
            scale = 0.96 + 0.14 * p;
            fillColor = line.highlightColor;
          }
          break;
        }
        case 'glow': {
          opacity = hasAppeared ? clamp(elapsed / 0.16, 0, 1) : 0;
          fillColor = isActive ? line.highlightColor : line.textColor;
          if (isActive) {
            const dur = Math.max(word.endSec - word.startSec, 0.001);
            const intensity = 0.6 + 0.4 * clamp(elapsed / dur, 0, 1);
            glowBlur = 32 * intensity * scaleFactor;
          }
          break;
        }
        case 'slideUp': {
          const p = hasAppeared ? easeOutCubic(elapsed / 0.26) : 0;
          opacity = p;
          offsetY = (1 - p) * 28 * scaleFactor;
          fillColor = isActive ? line.highlightColor : line.textColor;
          break;
        }
        case 'typewriter': {
          const p = hasAppeared ? clamp(elapsed / 0.2, 0, 1) : 0;
          opacity = p;
          offsetX = (1 - p) * 20 * scaleFactor;
          const isLatest =
            hasAppeared &&
            (index === line.words.length - 1 ||
              currentSec < (line.words[index + 1]?.startSec ?? Infinity));
          fillColor = isLatest ? line.highlightColor : line.textColor;
          drawCursor = isLatest;
          break;
        }
        case 'wave': {
          const phase = currentSec * 6.5 - index * 0.7;
          offsetY = Math.sin(phase) * (isActive ? 10 : 5) * scaleFactor;
          scale = isActive ? 1.1 : 1;
          fillColor = isActive ? line.highlightColor : line.textColor;
          if (isActive && shadowEnabled) {
            glowBlur = 16 * scaleFactor;
          }
          break;
        }
        case 'handwritten': {
          const p = hasAppeared ? easeOutCubic(elapsed / 0.24) : 0;
          opacity = hasAppeared ? p : 0.18;
          offsetY = (hasAppeared ? (1 - p) * 10 : 4) * scaleFactor;
          scale = isActive ? 1.04 : 1;
          fillColor = isActive ? line.highlightColor : line.textColor;
          break;
        }
        case 'monoBox': {
          opacity = hasAppeared
            ? 0.4 + 0.6 * clamp(elapsed / 0.14, 0, 1)
            : 0.35;
          fillColor = isActive ? line.highlightColor : line.textColor;
          break;
        }
      }

      if (opacity > 0.01) {
        const ws = word.style;
        const wFontSize = item.wordFontSize ?? fontSize;
        const wPadX = item.customPadX ?? pillPadX;
        const wPadY = item.customPadY ?? pillPadY;
        const effectiveFill = ws?.textColor ?? fillColor;
        const hasCustomBg = Boolean(ws?.bgColor);
        const wordCenterX = cursorX + width / 2;
        ctx.save();
        if (item.wordFontStr) {
          ctx.font = item.wordFontStr;
        }
        ctx.globalAlpha = opacity;
        ctx.translate(wordCenterX + offsetX, rowCenterY + offsetY);
        if (ws?.tiltAngle && Math.abs(ws.tiltAngle) > 0.05) {
          ctx.rotate((ws.tiltAngle * Math.PI) / 180);
        }
        ctx.scale(scale, scale);

        const drawX = -width / 2;

        // Custom per-word pill/box background OR active pill background for 'box' preset
        if (hasCustomBg && ws?.bgColor) {
          ctx.save();
          ctx.fillStyle = ws.bgColor;
          drawRoundedRect(
            ctx,
            drawX,
            -wFontSize * 0.58 - wPadY,
            width,
            wFontSize * 1.16 + wPadY * 2,
            Math.round((ws.bgRadiusPx ?? 12) * scaleFactor)
          );
          ctx.fill();
          ctx.restore();
        } else if (isPillPreset && isActive) {
          ctx.save();
          ctx.fillStyle = line.highlightColor;
          ctx.shadowColor = 'rgba(0,0,0,0.35)';
          ctx.shadowBlur = 18 * scaleFactor;
          ctx.shadowOffsetY = 5 * scaleFactor;
          drawRoundedRect(
            ctx,
            drawX,
            -wFontSize * 0.56 - wPadY,
            width,
            wFontSize * 1.12 + wPadY * 2,
            wFontSize * 0.22
          );
          ctx.fill();
          ctx.restore();
        }

        // Karaoke sweep underline
        if (line.preset === 'karaoke' && karaokeProgress > 0 && !hasCustomBg) {
          ctx.save();
          ctx.fillStyle = hexToRgba(line.highlightColor, 0.32);
          const sweepW = width * karaokeProgress;
          const barH = wFontSize * 0.32;
          drawRoundedRect(
            ctx,
            drawX,
            wFontSize * 0.2,
            sweepW,
            barH,
            4 * scaleFactor
          );
          ctx.fill();
          ctx.restore();
        }

        // Glow (translucent aura behind crisp dark contrast edge) or drop shadow
        if (glowBlur > 0 && !hasCustomBg) {
          ctx.save();
          ctx.shadowColor = hexToRgba(line.highlightColor, 0.45);
          ctx.shadowBlur = glowBlur;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
          ctx.fillStyle = effectiveFill;
          ctx.fillText(textToDraw, drawX + wPadX, 0);
          ctx.restore();

          if (shadowEnabled) {
            ctx.shadowColor = 'rgba(0,0,0,0.88)';
            ctx.shadowBlur = 5 * scaleFactor;
            ctx.shadowOffsetX = 0;
            ctx.shadowOffsetY = 2 * scaleFactor;
          }
        } else if (shadowEnabled && !isMonoBox && !hasCustomBg) {
          ctx.shadowColor = 'rgba(0,0,0,0.68)';
          ctx.shadowBlur = 10 * scaleFactor;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 3 * scaleFactor;
        }

        // Stroke first (paint-order: stroke fill)
        if (strokeWidth > 0 && (!hasCustomBg || ws?.strokeColor)) {
          ctx.strokeStyle = ws?.strokeColor ?? line.strokeColor;
          ctx.lineWidth = strokeWidth * 2;
          ctx.strokeText(textToDraw, drawX + wPadX, 0);
        }

        // Crisp fill text
        if (glowBlur > 0) {
          ctx.shadowBlur = 0;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
        }
        ctx.fillStyle = effectiveFill;
        ctx.fillText(textToDraw, drawX + wPadX, 0);

        // Optional per-word strikethrough
        if (ws?.strikethrough) {
          ctx.save();
          const strikeH = Math.max(3, Math.round(wFontSize * 0.075));
          ctx.fillStyle = effectiveFill;
          drawRoundedRect(
            ctx,
            drawX + wPadX,
            -strikeH / 2,
            width - wPadX * 2,
            strikeH,
            strikeH / 2
          );
          ctx.fill();
          ctx.restore();
        }

        // Typewriter cursor bar
        if (drawCursor) {
          ctx.shadowBlur = 0;
          ctx.fillStyle = line.highlightColor;
          ctx.fillRect(
            width / 2 + 4 * scaleFactor,
            -wFontSize * 0.45,
            3 * scaleFactor,
            wFontSize * 0.9
          );
        }

        ctx.restore();
      }

      cursorX += width + wordGap;
    }
  });

  ctx.restore();
}

/** Draw a decoded WebCodecs VideoFrame with tkhd rotation & object-fit: cover */
function drawDecodedVideoFrame(
  ctx: CanvasRenderingContext2D,
  frame: VideoFrame,
  rotationDeg: 0 | 90 | 180 | 270,
  width: number,
  height: number
): void {
  const codedW = frame.displayWidth || frame.codedWidth;
  const codedH = frame.displayHeight || frame.codedHeight;
  if (codedW <= 0 || codedH <= 0) return;

  const isRotated90 = rotationDeg === 90 || rotationDeg === 270;
  const displayW = isRotated90 ? codedH : codedW;
  const displayH = isRotated90 ? codedW : codedH;
  const coverScale = Math.max(width / displayW, height / displayH);
  const drawW = codedW * coverScale;
  const drawH = codedH * coverScale;

  ctx.save();
  ctx.translate(width / 2, height / 2);
  if (rotationDeg !== 0) {
    ctx.rotate((rotationDeg * Math.PI) / 180);
  }
  ctx.drawImage(frame, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

/**
 * Sequential hardware-accelerated frame source powered by WebCodecs `VideoDecoder`
 * + streaming ISO-BMFF demuxer. Decodes each source frame ONCE in linear order with
 * bounded GPU memory (~6 frames), eliminating `<video>.currentTime` seek glitches.
 */
class SequentialWebCodecsVideoSource {
  readonly track: DemuxedVideoTrack;
  private readonly reader: StreamingSampleReader;
  private readonly decoder: VideoDecoder;
  private readonly decodedQueue: VideoFrame[] = [];
  private decoderError: Error | null = null;
  private nextSampleIndex = 0;
  private flushed = false;
  private currentFrame: VideoFrame | null = null;
  private waiters: Array<() => void> = [];

  private constructor(
    blob: Blob,
    track: DemuxedVideoTrack,
    config: VideoDecoderConfig
  ) {
    this.track = track;
    this.reader = new StreamingSampleReader(blob);
    this.decoder = new VideoDecoder({
      output: (frame) => {
        // Keep queue sorted by presentation timestamp in case of minor timestamp jitter
        if (
          this.decodedQueue.length === 0 ||
          frame.timestamp >= this.decodedQueue[this.decodedQueue.length - 1].timestamp
        ) {
          this.decodedQueue.push(frame);
        } else {
          let insertIdx = this.decodedQueue.length;
          while (
            insertIdx > 0 &&
            this.decodedQueue[insertIdx - 1].timestamp > frame.timestamp
          ) {
            insertIdx--;
          }
          this.decodedQueue.splice(insertIdx, 0, frame);
        }
        this.notifyWaiters();
      },
      error: (err) => {
        this.decoderError =
          err instanceof Error ? err : new Error(String(err));
        this.notifyWaiters();
      },
    });
    this.decoder.configure(config);
  }

  static async tryCreate(
    blob: Blob
  ): Promise<SequentialWebCodecsVideoSource | null> {
    if (
      typeof VideoDecoder === 'undefined' ||
      typeof EncodedVideoChunk === 'undefined'
    ) {
      return null;
    }

    const track = await demuxMp4VideoTrack(blob).catch(() => null);
    if (!track || track.samples.length === 0) return null;

    const hwModes: HardwareAcceleration[] = [
      'prefer-hardware',
      'no-preference',
    ];
    for (const hardwareAcceleration of hwModes) {
      const config: VideoDecoderConfig = {
        codec: track.codec,
        codedWidth: track.codedWidth,
        codedHeight: track.codedHeight,
        ...(track.description ? { description: track.description } : {}),
        hardwareAcceleration,
        optimizeForLatency: false,
      };
      const support = await VideoDecoder.isConfigSupported(config).catch(() => ({
        supported: false,
      }));
      if (support.supported) {
        return new SequentialWebCodecsVideoSource(blob, track, config);
      }
    }

    return null;
  }

  private notifyWaiters(): void {
    if (this.waiters.length === 0) return;
    const list = this.waiters;
    this.waiters = [];
    for (const fn of list) fn();
  }

  private waitForDecoderEvent(): Promise<void> {
    return new Promise((resolve) => {
      this.waiters.push(resolve);
      window.setTimeout(resolve, 25);
    });
  }

  private async pumpSamples(): Promise<void> {
    if (this.decoderError) throw this.decoderError;

    // Feed enough encoded samples to keep hardware decoder busy while bounding GPU memory
    while (
      this.nextSampleIndex < this.track.samples.length &&
      this.decodedQueue.length < 8 &&
      this.decoder.decodeQueueSize < 16
    ) {
      const s = this.track.samples[this.nextSampleIndex++];
      const bytes = await this.reader.readSample(s.offset, s.size);
      const chunk = new EncodedVideoChunk({
        type: s.isKey ? 'key' : 'delta',
        timestamp: s.ptsUs,
        duration: s.durationUs,
        data: bytes,
      });
      this.decoder.decode(chunk);
    }

    if (this.nextSampleIndex >= this.track.samples.length && !this.flushed) {
      this.flushed = true;
      await this.decoder.flush();
      this.notifyWaiters();
    }
  }

  /**
   * Advances sequentially and returns the exact decoded `VideoFrame` covering `targetUs`.
   * Never seeks backward; discards and closes older frames immediately.
   */
  async getFrameAt(targetUs: number): Promise<VideoFrame | null> {
    while (true) {
      if (this.decoderError) throw this.decoderError;

      // Ensure we have at least one lookahead frame past targetUs (unless EOF)
      while (
        (this.decodedQueue.length === 0 ||
          this.decodedQueue[this.decodedQueue.length - 1].timestamp <= targetUs) &&
        !(this.flushed && this.decoder.decodeQueueSize === 0)
      ) {
        await this.pumpSamples();
        if (this.decoderError) throw this.decoderError;
        if (
          this.decodedQueue.length > 0 &&
          this.decodedQueue[this.decodedQueue.length - 1].timestamp > targetUs
        ) {
          break;
        }
        if (this.flushed && this.decoder.decodeQueueSize === 0) {
          break;
        }
        await this.waitForDecoderEvent();
      }

      // Advance `currentFrame` while the next queued frame's timestamp is <= targetUs (+2ms tolerance)
      while (
        this.decodedQueue.length > 0 &&
        (this.currentFrame === null ||
          this.decodedQueue[0].timestamp <= targetUs + 2000)
      ) {
        const next = this.decodedQueue.shift()!;
        if (this.currentFrame) {
          this.currentFrame.close();
        }
        this.currentFrame = next;
      }

      return this.currentFrame;
    }
  }

  close(): void {
    if (this.currentFrame) {
      this.currentFrame.close();
      this.currentFrame = null;
    }
    while (this.decodedQueue.length > 0) {
      this.decodedQueue.shift()?.close();
    }
    this.reader.dispose();
    try {
      if (this.decoder.state !== 'closed') {
        this.decoder.close();
      }
    } catch {
      // Already closed
    }
  }
}

/**
 * Guarantees strictly monotonic decode timestamps (DTS) and valid non-negative
 * composition time offsets (CTTS) when feeding `VideoEncoder` chunks to `mp4-muxer`,
 * preventing negative `stts` wrap-around corruption even if a hardware encoder emits B-frames.
 */
class SafeVideoMuxerWriter {
  private readonly muxer: Muxer<ArrayBufferTarget>;
  private readonly fps: number;
  private readonly pending: Array<{
    data: Uint8Array;
    type: 'key' | 'delta';
    ptsUs: number;
    durationUs: number;
    meta?: EncodedVideoChunkMetadata;
  }> = [];
  private mode: 'detecting' | 'monotonic' | 'reordered' = 'detecting';
  private emittedCount = 0;
  private lastRawPtsUs = -Infinity;
  private reorderShiftUs = 0;

  constructor(muxer: Muxer<ArrayBufferTarget>, fps: number) {
    this.muxer = muxer;
    this.fps = fps;
  }

  push(chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata): void {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    const ptsUs = Math.max(0, chunk.timestamp);
    const frameDurUs = Math.round(1_000_000 / this.fps);
    const durationUs = chunk.duration && chunk.duration > 0 ? chunk.duration : frameDurUs;

    if (this.mode === 'detecting') {
      if (ptsUs < this.lastRawPtsUs) {
        this.mode = 'reordered';
        this.reorderShiftUs = frameDurUs * 6;
        this.flushPending();
      } else {
        this.lastRawPtsUs = ptsUs;
        this.pending.push({ data, type: chunk.type, ptsUs, durationUs, meta });
        if (this.pending.length >= 12) {
          this.mode = 'monotonic';
          this.flushPending();
        }
        return;
      }
    }

    this.writeOne({ data, type: chunk.type, ptsUs, durationUs, meta });
  }

  finalizePending(): void {
    if (this.mode === 'detecting') {
      this.mode = 'monotonic';
    }
    this.flushPending();
  }

  private flushPending(): void {
    while (this.pending.length > 0) {
      const item = this.pending.shift()!;
      this.writeOne(item);
    }
  }

  private writeOne(item: {
    data: Uint8Array;
    type: 'key' | 'delta';
    ptsUs: number;
    durationUs: number;
    meta?: EncodedVideoChunkMetadata;
  }): void {
    const idx = this.emittedCount++;
    const dtsUs = Math.round((idx * 1_000_000) / this.fps);
    const nextDtsUs = Math.round(((idx + 1) * 1_000_000) / this.fps);
    const exactDurUs = Math.max(1, nextDtsUs - dtsUs);

    if (this.mode === 'monotonic' && item.ptsUs >= dtsUs - exactDurUs) {
      this.muxer.addVideoChunkRaw(
        item.data,
        item.type,
        dtsUs,
        exactDurUs,
        item.meta,
        0
      );
      return;
    }

    // Reordered B-frame stream: guarantee non-negative unsigned CTTS & monotonic DTS
    const shiftedPtsUs = item.ptsUs + this.reorderShiftUs;
    const ctoUs = Math.max(0, shiftedPtsUs - dtsUs);
    this.muxer.addVideoChunkRaw(
      item.data,
      item.type,
      dtsUs + ctoUs,
      exactDurUs,
      item.meta,
      ctoUs
    );
  }
}

function loadVideoElement(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.style.position = 'fixed';
    video.style.left = '-99999px';
    video.style.top = '-99999px';
    video.style.width = '2px';
    video.style.height = '2px';
    video.style.opacity = '0.001';
    video.style.pointerEvents = 'none';
    document.body.appendChild(video);

    const cleanupError = () => {
      video.remove();
      reject(new Error('Failed to load video for export.'));
    };

    video.onloadeddata = () => resolve(video);
    video.onerror = cleanupError;
    video.src = url;
    video.load();
  });
}

/**
 * Fallback frame seek for non-MP4 containers (e.g. WebM).
 * Uses `createImageBitmap(video)` after `seeked` to force the browser to materialize
 * the freshly decoded GPU frame instead of racing a fixed timeout.
 */
async function seekVideoFrameAndDraw(
  video: HTMLVideoElement,
  timeSec: number,
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): Promise<void> {
  const maxTime = Number.isFinite(video.duration)
    ? Math.max(0, video.duration - 0.004)
    : timeSec;
  const target = clamp(timeSec, 0, maxTime);

  if (Math.abs(video.currentTime - target) >= 0.0008 || video.readyState < 2) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        video.removeEventListener('seeked', done);
        clearTimeout(timer);
        resolve();
      };
      const timer = window.setTimeout(done, 5000);
      video.addEventListener('seeked', done, { once: true });
      video.currentTime = target;
    });

    if (video.readyState < 2) {
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          video.removeEventListener('canplay', finish);
          clearTimeout(t);
          resolve();
        };
        const t = window.setTimeout(finish, 2500);
        video.addEventListener('canplay', finish, { once: true });
      });
    }
  }

  if (typeof createImageBitmap === 'function' && video.videoWidth > 0) {
    try {
      const bitmap = await createImageBitmap(video);
      try {
        const srcRatio = bitmap.width / bitmap.height;
        const dstRatio = width / height;
        let sx = 0;
        let sy = 0;
        let sw = bitmap.width;
        let sh = bitmap.height;
        if (srcRatio > dstRatio) {
          sw = bitmap.height * dstRatio;
          sx = (bitmap.width - sw) / 2;
        } else {
          sh = bitmap.width / dstRatio;
          sy = (bitmap.height - sh) / 2;
        }
        ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
        return;
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to direct drawImage
    }
  }

  drawVideoOrBackdrop(ctx, video, width, height);
}

async function selectSupportedVideoCodec(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<VideoEncoderConfig> {
  const maxDim = Math.max(width, height);
  const needsLevel52 = maxDim > 2560 && fps > 30;
  const needsLevel51 = maxDim > 2560;
  const needsLevel42 = fps > 30 || maxDim > 1920;

  // Pick appropriate H.264 High/Main Profile Level for resolution + FPS
  const candidates = needsLevel52
    ? ['avc1.640034', 'avc1.640033', 'avc1.640032', 'avc1.4d0034', 'avc1.4d0033']
    : needsLevel51
      ? ['avc1.640033', 'avc1.640034', 'avc1.640032', 'avc1.4d0033', 'avc1.4d0032']
      : needsLevel42
        ? ['avc1.64002a', 'avc1.640032', 'avc1.640033', 'avc1.4d002a', 'avc1.640028']
        : ['avc1.640028', 'avc1.64002a', 'avc1.640032', 'avc1.4d002a', 'avc1.42001f'];

  const hwModes: HardwareAcceleration[] = ['prefer-hardware', 'no-preference'];

  for (const hardwareAcceleration of hwModes) {
    for (const codec of candidates) {
      // Prefer latencyMode: 'realtime' + VBR + avc format so hardware encoders disable B-frame
      // reordering (IPPP frames = zero playback glitches across all players/phones/editors)
      const preferredConfig: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        bitrateMode: 'variable',
        latencyMode: 'realtime',
        hardwareAcceleration,
        avc: { format: 'avc' },
      };
      const support = await VideoEncoder.isConfigSupported(preferredConfig).catch(
        () => ({ supported: false })
      );
      if (support.supported) {
        return preferredConfig;
      }

      const fallbackConfig: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        avc: { format: 'avc' },
      };
      const fallbackSupport = await VideoEncoder.isConfigSupported(fallbackConfig).catch(
        () => ({ supported: false })
      );
      if (fallbackSupport.supported) {
        return fallbackConfig;
      }
    }
  }

  throw new Error(
    'Your browser does not support H.264 WebCodecs video encoding at this resolution and frame rate. Try 1080p or 30fps, or use Chrome/Edge/Safari.'
  );
}

async function decodeProjectAudio(
  uploadedFile: File | null,
  videoUrl: string
): Promise<AudioBuffer | null> {
  if (!uploadedFile && !videoUrl) return null;

  const AudioContextCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioContextCtor) return null;

  let ctx: AudioContext | null = null;
  try {
    let arrayBuffer: ArrayBuffer | null = uploadedFile
      ? await uploadedFile.arrayBuffer()
      : await (await fetch(videoUrl)).arrayBuffer();

    ctx = new AudioContextCtor();
    // Pass arrayBuffer directly without .slice(0) so large videos don't double RAM usage
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    arrayBuffer = null;
    return audioBuffer.length > 0 ? audioBuffer : null;
  } catch {
    // Silent video or unsupported audio stream
    return null;
  } finally {
    if (ctx) {
      await ctx.close().catch(() => undefined);
    }
  }
}

async function encodeAudioTrack(
  audioBuffer: AudioBuffer,
  muxer: Muxer<ArrayBufferTarget>,
  codecConfig: { codec: 'aac' | 'opus'; webCodecsCodec: string },
  maxDurationSec: number,
  signal?: AbortSignal
): Promise<void> {
  let encoderError: Error | null = null;

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => {
      muxer.addAudioChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  const numberOfChannels = Math.min(audioBuffer.numberOfChannels, 2);
  const sampleRate = audioBuffer.sampleRate;

  audioEncoder.configure({
    codec: codecConfig.webCodecsCodec,
    numberOfChannels,
    sampleRate,
    bitrate: 192_000,
  });

  const maxSamples = Math.min(
    audioBuffer.length,
    Math.ceil(maxDurationSec * sampleRate)
  );
  const chunkFrames = 1024;

  for (let offset = 0; offset < maxSamples; offset += chunkFrames) {
    if (signal?.aborted) {
      audioEncoder.close();
      throw new DOMException('Export cancelled.', 'AbortError');
    }
    if (encoderError) throw encoderError;

    const frameCount = Math.min(chunkFrames, maxSamples - offset);
    const planar = new Float32Array(frameCount * numberOfChannels);
    for (let ch = 0; ch < numberOfChannels; ch++) {
      const channelData = audioBuffer.getChannelData(ch);
      planar.set(
        channelData.subarray(offset, offset + frameCount),
        ch * frameCount
      );
    }

    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: frameCount,
      numberOfChannels,
      timestamp: Math.round((offset / sampleRate) * 1_000_000),
      data: planar,
    });

    audioEncoder.encode(audioData);
    audioData.close();

    if (audioEncoder.encodeQueueSize > 16) {
      await new Promise((r) => setTimeout(r, 4));
    }
  }

  await audioEncoder.flush();
  audioEncoder.close();
  if (encoderError) throw encoderError;
}

/**
 * Renders the video project with burned-in animated Sinhala subtitles and original audio
 * directly into a downloadable H.264 MP4 Blob inside the browser.
 */
export async function exportProjectToMp4({
  project,
  uploadedFile,
  overrideAudioBuffer,
  quality = '1080p',
  fps: requestedFps,
  bitratePreset = 'high',
  signal,
  onProgress,
}: ExportMp4Options): Promise<Blob> {
  if (
    typeof window === 'undefined' ||
    typeof VideoEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined'
  ) {
    throw new Error(
      'MP4 export requires WebCodecs support (available in Chrome, Edge, and Safari).'
    );
  }

  const baseDims = ASPECT_DIMENSIONS[project.aspectRatio];
  const scaleFactor = getExportResolutionScale(quality);
  // H.264 requires even dimensions
  const width = Math.round((baseDims.width * scaleFactor) / 2) * 2;
  const height = Math.round((baseDims.height * scaleFactor) / 2) * 2;
  const fps = Math.max(15, Math.min(60, requestedFps ?? project.fps ?? 30));
  const durationSec = Math.max(0.5, project.durationSec);
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps));
  const bitrate = computeExportBitrate(width, height, fps, bitratePreset);

  onProgress?.({ percent: 2, stage: 'Loading Sinhala fonts…' });

  // Ensure all bundled Sinhala & display fonts used in the project are loaded for Canvas 2D
  await document.fonts.ready;
  const usedFonts = Array.from(new Set(project.lines.map((l) => l.fontFamily)));
  const extraDisplayLoads = [
    '600 60px "Inter"',
    '700 60px "Inter"',
    '800 60px "Inter"',
    '700 60px "Plus Jakarta Sans"',
    '800 60px "Plus Jakarta Sans"',
    '400 60px "Bebas Neue"',
    '700 60px "Montserrat"',
    '800 60px "Montserrat"',
    '900 60px "Montserrat"',
    'italic 900 60px "Montserrat"',
    '700 60px "Caveat"',
    '500 60px "Space Mono"',
    '600 60px "Playfair Display"',
    'italic 600 60px "Playfair Display"',
  ];
  await Promise.all([
    ...usedFonts.map((family) =>
      document.fonts.load(`700 60px "${family}"`).catch(() => undefined)
    ),
    ...extraDisplayLoads.map((spec) =>
      document.fonts.load(spec).catch(() => undefined)
    ),
  ]);

  if (signal?.aborted) throw new DOMException('Export cancelled.', 'AbortError');

  onProgress?.({ percent: 6, stage: 'Preparing video & audio tracks…' });

  // Decode audio FIRST so any temporary file ArrayBuffer is freed before opening video codecs
  const audioBuffer =
    overrideAudioBuffer ??
    (await decodeProjectAudio(uploadedFile, project.videoUrl));

  // Try sequential WebCodecs hardware VideoDecoder for MP4/MOV files (zero seek glitches!)
  let webCodecsSource: SequentialWebCodecsVideoSource | null = null;
  let videoEl: HTMLVideoElement | null = null;

  if (uploadedFile) {
    webCodecsSource = await SequentialWebCodecsVideoSource.tryCreate(uploadedFile);
  } else if (project.videoUrl) {
    try {
      const fetchedBlob = await (await fetch(project.videoUrl)).blob();
      webCodecsSource = await SequentialWebCodecsVideoSource.tryCreate(fetchedBlob);
    } catch {
      webCodecsSource = null;
    }
  }

  if (!webCodecsSource && project.videoUrl) {
    videoEl = await loadVideoElement(project.videoUrl);
  }

  try {
    // Probe supported audio encoder if source has audio
    let audioCodecChoice: {
      codec: 'aac' | 'opus';
      webCodecsCodec: string;
    } | null = null;

    if (audioBuffer && typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
      const channels = Math.min(audioBuffer.numberOfChannels, 2);
      const aacSupport = await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        numberOfChannels: channels,
        sampleRate: audioBuffer.sampleRate,
        bitrate: 192_000,
      }).catch(() => ({ supported: false }));

      if (aacSupport.supported) {
        audioCodecChoice = { codec: 'aac', webCodecsCodec: 'mp4a.40.2' };
      } else {
        const opusSupport = await AudioEncoder.isConfigSupported({
          codec: 'opus',
          numberOfChannels: channels,
          sampleRate: audioBuffer.sampleRate,
          bitrate: 192_000,
        }).catch(() => ({ supported: false }));
        if (opusSupport.supported) {
          audioCodecChoice = { codec: 'opus', webCodecsCodec: 'opus' };
        }
      }
    }

    const videoConfig = await selectSupportedVideoCodec(width, height, fps, bitrate);

    // Avoid peak RAM doubling on very large exports (>350 MB estimated)
    const estimatedBytes = (bitrate / 8) * durationSec;
    const fastStartMode: 'in-memory' | false =
      estimatedBytes > 350 * 1024 * 1024 ? false : 'in-memory';

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      fastStart: fastStartMode,
      firstTimestampBehavior: 'offset',
      video: {
        codec: 'avc',
        width,
        height,
        frameRate: fps,
      },
      ...(audioBuffer && audioCodecChoice
        ? {
            audio: {
              codec: audioCodecChoice.codec,
              numberOfChannels: Math.min(audioBuffer.numberOfChannels, 2),
              sampleRate: audioBuffer.sampleRate,
            },
          }
        : {}),
    });

    const safeVideoWriter = new SafeVideoMuxerWriter(muxer, fps);
    let videoEncoderError: Error | null = null;
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => {
        safeVideoWriter.push(chunk, meta);
      },
      error: (err) => {
        videoEncoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    videoEncoder.configure(videoConfig);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      videoEncoder.close();
      throw new Error('Could not initialize 2D canvas context.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Initialize AI Depth Caption segmenter if any line enables depthEffect on an uploaded video
    const hasVideoSource = Boolean(webCodecsSource || videoEl);
    const needsDepth = Boolean(
      hasVideoSource && project.lines.some((l) => l.depthEffect)
    );
    let depthSegmenter: ImageSegmenter | null = null;
    let depthSrcCanvas: HTMLCanvasElement | null = null;
    let depthSrcCtx: CanvasRenderingContext2D | null = null;
    let depthFgCanvas: HTMLCanvasElement | null = null;

    if (needsDepth) {
      onProgress?.({ percent: 8, stage: 'Loading AI Depth segmentation model…' });
      try {
        depthSegmenter = await getDepthSegmenter();
        depthSrcCanvas = document.createElement('canvas');
        depthSrcCanvas.width = width;
        depthSrcCanvas.height = height;
        depthSrcCtx = depthSrcCanvas.getContext('2d');

        depthFgCanvas = document.createElement('canvas');
        depthFgCanvas.width = width;
        depthFgCanvas.height = height;
      } catch {
        depthSegmenter = null;
      }
    }

    // Render and encode each video frame with exact drift-free microsecond timestamps
    const keyFrameInterval = Math.max(1, fps * 2);
    const decoderModeLabel = webCodecsSource ? 'HW sequential' : 'compat';

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (signal?.aborted) {
        videoEncoder.close();
        throw new DOMException('Export cancelled.', 'AbortError');
      }
      if (videoEncoderError) {
        videoEncoder.close();
        throw videoEncoderError;
      }

      const timestampUs = Math.round((frameIdx * 1_000_000) / fps);
      const nextTimestampUs = Math.round(((frameIdx + 1) * 1_000_000) / fps);
      const currentSec = frameIdx / fps;

      if (webCodecsSource) {
        const decodedFrame = await webCodecsSource.getFrameAt(timestampUs);
        if (decodedFrame) {
          drawDecodedVideoFrame(
            ctx,
            decodedFrame,
            webCodecsSource.track.rotationDeg,
            width,
            height
          );
        } else {
          drawVideoOrBackdrop(ctx, null, width, height);
        }
      } else if (videoEl) {
        await seekVideoFrameAndDraw(videoEl, currentSec, ctx, width, height);
      } else {
        drawVideoOrBackdrop(ctx, null, width, height);
      }

      const activeLine = project.lines.find(
        (l) => currentSec >= l.startSec && currentSec < l.endSec
      );
      const useDepthForFrame = Boolean(
        activeLine?.depthEffect &&
          depthSegmenter &&
          depthSrcCanvas &&
          depthSrcCtx &&
          depthFgCanvas
      );

      // Capture raw video frame before drawing bottom fade so AI person segmentation stays accurate
      if (useDepthForFrame && depthSrcCtx) {
        depthSrcCtx.drawImage(canvas, 0, 0);
      }

      // Draw optional bottom-up color fade behind captions (honors trimmed time ranges)
      drawBottomFadeOverlay(ctx, project.bottomFade, currentSec, width, height);

      if (activeLine) {
        drawCaptionLine(ctx, activeLine, currentSec, width, height, scaleFactor);

        if (
          useDepthForFrame &&
          depthSegmenter &&
          depthSrcCanvas &&
          depthFgCanvas
        ) {
          const ok = renderForegroundCutout(
            depthSegmenter,
            depthSrcCanvas,
            depthFgCanvas,
            activeLine.depthThreshold ?? 0.45
          );
          if (ok) {
            ctx.drawImage(depthFgCanvas, 0, 0, width, height);
          }
        }
      }

      const videoFrame = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: Math.max(1, nextTimestampUs - timestampUs),
      });

      videoEncoder.encode(videoFrame, {
        keyFrame: frameIdx % keyFrameInterval === 0,
      });
      videoFrame.close();

      // Tight GPU VRAM backpressure guard so encoder queue stays bounded on long high-res videos
      while (videoEncoder.encodeQueueSize > 3) {
        await new Promise((r) => setTimeout(r, 4));
      }

      if (frameIdx % 4 === 0 || frameIdx === totalFrames - 1) {
        const ratio = (frameIdx + 1) / totalFrames;
        const percent = Math.round(
          10 + ratio * (audioBuffer && audioCodecChoice ? 76 : 86)
        );
        onProgress?.({
          percent,
          stage: `Rendering frame ${frameIdx + 1} / ${totalFrames} (${fps}fps · ${decoderModeLabel})…`,
        });
      }
    }

    onProgress?.({ percent: 88, stage: 'Finalizing video stream…' });
    await videoEncoder.flush();
    videoEncoder.close();
    safeVideoWriter.finalizePending();
    if (videoEncoderError) throw videoEncoderError;

    // Encode original or denoised audio if present
    if (audioBuffer && audioCodecChoice) {
      onProgress?.({ percent: 92, stage: 'Encoding audio track…' });
      await encodeAudioTrack(
        audioBuffer,
        muxer,
        audioCodecChoice,
        durationSec,
        signal
      );
    }

    onProgress?.({ percent: 98, stage: 'Packaging MP4 file…' });
    muxer.finalize();
    onProgress?.({ percent: 100, stage: 'Done!' });

    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    if (webCodecsSource) {
      webCodecsSource.close();
    }
    if (videoEl) {
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.load();
      videoEl.remove();
    }
  }
}
