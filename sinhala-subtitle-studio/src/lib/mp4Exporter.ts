import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import {
  ASPECT_DIMENSIONS,
  type CaptionLine,
  type VideoProject,
  type WordToken,
} from '@/types/caption';
import {
  getDepthSegmenter,
  renderForegroundCutout,
} from '@/lib/depthSegmentation';

export type ExportQuality = '1080p' | '720p';

export interface Mp4ExportProgress {
  percent: number;
  stage: string;
}

export interface ExportMp4Options {
  project: VideoProject;
  uploadedFile: File | null;
  quality?: ExportQuality;
  signal?: AbortSignal;
  onProgress?: (progress: Mp4ExportProgress) => void;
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
  const defaultTracking = isMonoBox ? 4 : isHandwritten ? 3 : 0;
  const letterSpacingPx =
    ((line.letterSpacing ?? 0) !== 0
      ? (line.letterSpacing ?? 0)
      : defaultTracking) * scaleFactor;
  const lineSpacing = line.lineSpacing ?? 1.25;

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

  // Measure every whole word and wrap into rows
  const measured: MeasuredWord[] = line.words.map((word, index) => {
    const displayText =
      isHandwritten || isMonoBox ? word.text.toUpperCase() : word.text;
    return {
      word,
      index,
      displayText,
      width: ctx.measureText(displayText).width + pillPadX * 2,
    };
  });

  const rows: MeasuredWord[][] = [];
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
        const wordCenterX = cursorX + width / 2;
        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.translate(wordCenterX + offsetX, rowCenterY + offsetY);
        ctx.scale(scale, scale);

        const drawX = -width / 2;

        // Active pill background for 'box' preset
        if (isPillPreset && isActive) {
          ctx.save();
          ctx.fillStyle = line.highlightColor;
          ctx.shadowColor = 'rgba(0,0,0,0.35)';
          ctx.shadowBlur = 18 * scaleFactor;
          ctx.shadowOffsetY = 5 * scaleFactor;
          drawRoundedRect(
            ctx,
            drawX,
            -fontSize * 0.56 - pillPadY,
            width,
            fontSize * 1.12 + pillPadY * 2,
            fontSize * 0.22
          );
          ctx.fill();
          ctx.restore();
        }

        // Karaoke sweep underline
        if (line.preset === 'karaoke' && karaokeProgress > 0) {
          ctx.save();
          ctx.fillStyle = hexToRgba(line.highlightColor, 0.32);
          const sweepW = width * karaokeProgress;
          const barH = fontSize * 0.32;
          drawRoundedRect(
            ctx,
            drawX,
            fontSize * 0.2,
            sweepW,
            barH,
            4 * scaleFactor
          );
          ctx.fill();
          ctx.restore();
        }

        // Glow (translucent aura behind crisp dark contrast edge) or drop shadow
        if (glowBlur > 0) {
          ctx.save();
          ctx.shadowColor = hexToRgba(line.highlightColor, 0.45);
          ctx.shadowBlur = glowBlur;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
          ctx.fillStyle = fillColor;
          ctx.fillText(textToDraw, drawX + pillPadX, 0);
          ctx.restore();

          if (shadowEnabled) {
            ctx.shadowColor = 'rgba(0,0,0,0.88)';
            ctx.shadowBlur = 5 * scaleFactor;
            ctx.shadowOffsetX = 0;
            ctx.shadowOffsetY = 2 * scaleFactor;
          }
        } else if (shadowEnabled && !isMonoBox) {
          ctx.shadowColor = 'rgba(0,0,0,0.68)';
          ctx.shadowBlur = 10 * scaleFactor;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 3 * scaleFactor;
        }

        // Stroke first (paint-order: stroke fill)
        if (strokeWidth > 0) {
          ctx.strokeStyle = line.strokeColor;
          ctx.lineWidth = strokeWidth * 2;
          ctx.strokeText(textToDraw, drawX + pillPadX, 0);
        }

        // Crisp fill text
        if (glowBlur > 0) {
          ctx.shadowBlur = 0;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
        }
        ctx.fillStyle = fillColor;
        ctx.fillText(textToDraw, drawX + pillPadX, 0);

        // Typewriter cursor bar
        if (drawCursor) {
          ctx.shadowBlur = 0;
          ctx.fillStyle = line.highlightColor;
          ctx.fillRect(
            width / 2 + 4 * scaleFactor,
            -fontSize * 0.45,
            3 * scaleFactor,
            fontSize * 0.9
          );
        }

        ctx.restore();
      }

      cursorX += width + wordGap;
    }
  });

  ctx.restore();
}

function loadVideoElement(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.onloadeddata = () => resolve(video);
    video.onerror = () => reject(new Error('Failed to load video for export.'));
    video.src = url;
    video.load();
  });
}

function seekVideoFrame(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve) => {
    const target = clamp(
      timeSec,
      0,
      Math.max(0, (Number.isFinite(video.duration) ? video.duration : timeSec) - 0.005)
    );
    if (Math.abs(video.currentTime - target) < 0.001 && video.readyState >= 2) {
      resolve();
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', finish);
      clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 1500);
    video.addEventListener('seeked', finish, { once: true });
    video.currentTime = target;
  });
}

async function selectSupportedVideoCodec(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<VideoEncoderConfig> {
  const candidates = [
    'avc1.640028', // High Profile Level 4.0 (1080p)
    'avc1.640032', // High Profile Level 5.0
    'avc1.4d002a', // Main Profile Level 4.2
    'avc1.42001f', // Baseline
  ];

  for (const codec of candidates) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
    };
    const support = await VideoEncoder.isConfigSupported(config);
    if (support.supported) {
      return config;
    }
  }

  throw new Error(
    'Your browser does not support H.264 WebCodecs video encoding. Please use Chrome, Edge, or Safari.'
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
    const arrayBuffer = uploadedFile
      ? await uploadedFile.arrayBuffer()
      : await (await fetch(videoUrl)).arrayBuffer();

    ctx = new AudioContextCtor();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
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
    bitrate: 128_000,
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
  quality = '1080p',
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
  const scaleFactor = quality === '720p' ? 2 / 3 : 1;
  // H.264 requires even dimensions
  const width = Math.round((baseDims.width * scaleFactor) / 2) * 2;
  const height = Math.round((baseDims.height * scaleFactor) / 2) * 2;
  const fps = Math.max(15, Math.min(60, project.fps || 30));
  const durationSec = Math.max(0.5, project.durationSec);
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps));
  const bitrate = quality === '1080p' ? 8_000_000 : 4_500_000;

  onProgress?.({ percent: 2, stage: 'Loading Sinhala fonts…' });

  // Ensure all bundled Sinhala & display fonts used in the project are loaded for Canvas 2D
  await document.fonts.ready;
  const usedFonts = Array.from(new Set(project.lines.map((l) => l.fontFamily)));
  const extraDisplayLoads = [
    '800 60px "Montserrat"',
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

  const videoEl = project.videoUrl
    ? await loadVideoElement(project.videoUrl)
    : null;

  const audioBuffer = await decodeProjectAudio(uploadedFile, project.videoUrl);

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
      bitrate: 128_000,
    }).catch(() => ({ supported: false }));

    if (aacSupport.supported) {
      audioCodecChoice = { codec: 'aac', webCodecsCodec: 'mp4a.40.2' };
    } else {
      const opusSupport = await AudioEncoder.isConfigSupported({
        codec: 'opus',
        numberOfChannels: channels,
        sampleRate: audioBuffer.sampleRate,
        bitrate: 128_000,
      }).catch(() => ({ supported: false }));
      if (opusSupport.supported) {
        audioCodecChoice = { codec: 'opus', webCodecsCodec: 'opus' };
      }
    }
  }

  const videoConfig = await selectSupportedVideoCodec(width, height, fps, bitrate);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    fastStart: 'in-memory',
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

  let videoEncoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      videoEncoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  videoEncoder.configure(videoConfig);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    videoEncoder.close();
    throw new Error('Could not initialize 2D canvas context.');
  }

  // Initialize AI Depth Caption segmenter if any line enables depthEffect on an uploaded video
  const needsDepth = Boolean(
    videoEl && project.lines.some((l) => l.depthEffect)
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

  // Render and encode each video frame
  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameInterval = Math.max(1, fps * 2);

  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
    if (signal?.aborted) {
      videoEncoder.close();
      throw new DOMException('Export cancelled.', 'AbortError');
    }
    if (videoEncoderError) {
      videoEncoder.close();
      throw videoEncoderError;
    }

    const currentSec = frameIdx / fps;
    if (videoEl) {
      await seekVideoFrame(videoEl, currentSec);
    }

    drawVideoOrBackdrop(ctx, videoEl, width, height);

    const activeLine = project.lines.find(
      (l) => currentSec >= l.startSec && currentSec < l.endSec
    );
    if (activeLine) {
      const useDepthForFrame = Boolean(
        activeLine.depthEffect &&
          depthSegmenter &&
          depthSrcCanvas &&
          depthSrcCtx &&
          depthFgCanvas
      );

      if (useDepthForFrame && depthSrcCtx) {
        depthSrcCtx.drawImage(canvas, 0, 0);
      }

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
      timestamp: frameIdx * frameDurationUs,
      duration: frameDurationUs,
    });

    videoEncoder.encode(videoFrame, {
      keyFrame: frameIdx % keyFrameInterval === 0,
    });
    videoFrame.close();

    // Backpressure guard so memory stays bounded
    while (videoEncoder.encodeQueueSize > 8) {
      await new Promise((r) => setTimeout(r, 5));
    }

    if (frameIdx % 4 === 0 || frameIdx === totalFrames - 1) {
      const ratio = (frameIdx + 1) / totalFrames;
      const percent = Math.round(10 + ratio * (audioBuffer && audioCodecChoice ? 76 : 86));
      onProgress?.({
        percent,
        stage: `Rendering frame ${frameIdx + 1} / ${totalFrames}…`,
      });
    }
  }

  onProgress?.({ percent: 88, stage: 'Finalizing video stream…' });
  await videoEncoder.flush();
  videoEncoder.close();
  if (videoEncoderError) throw videoEncoderError;

  // Encode original audio if present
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
}
