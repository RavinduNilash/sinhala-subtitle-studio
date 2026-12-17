import type { CaptionLine, WordToken } from '@/types/caption';
import type { CaptionStylePreset } from '@/types/captionStyles';
import {
  clamp,
  colorWithAlpha,
  computeWordAnimationState,
  hasLineContainerBox,
  isDarkHexColor,
  type WordAnimationFrameState,
} from '@/lib/captionStyleEngine';
import {
  buildPairedFontFamily,
  ensureSafeSinhalaLineHeight,
  getSinhalaVerticalHeadroomPx,
  resolveKeyWordIds,
  splitLanguageRuns,
  type LanguageTextRun,
} from '@/lib/sinhalaTextUtils';
import {
  getCustomWordBoxPadding,
  resolveWordFontSize,
} from '@/lib/wordStyleUtils';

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

function setCanvasLetterSpacing(
  ctx: CanvasRenderingContext2D,
  px: number
): void {
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
      `${px}px`;
  }
}

interface MeasuredRun {
  text: string;
  font: string;
  width: number;
}

interface MeasuredStyledWord {
  word: WordToken;
  index: number;
  state: WordAnimationFrameState;
  fontSize: number;
  runs: MeasuredRun[];
  textWidth: number;
  padX: number;
  padY: number;
  boxWidth: number;
  boxHeight: number;
}

function buildFontString(
  lang: 'si' | 'en',
  fontSize: number,
  preset: CaptionStylePreset,
  wordOverride?: WordToken['style']
): string {
  const isItalic =
    wordOverride?.italic !== undefined
      ? wordOverride.italic
      : Boolean(preset.typography.italic);
  const italic = isItalic ? 'italic ' : '';
  const weight = wordOverride?.fontWeight ?? preset.typography.fontWeight ?? 700;
  const family = buildPairedFontFamily(
    lang,
    wordOverride?.fontFamily ?? preset.typography.sinhalaFont,
    preset.typography.englishFont
  );
  return `${italic}${weight} ${fontSize}px ${family}`;
}

function measureWordRuns(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontSize: number,
  preset: CaptionStylePreset,
  letterSpacingPx: number,
  wordOverride?: WordToken['style']
): { runs: MeasuredRun[]; textWidth: number } {
  const langRuns: LanguageTextRun[] = splitLanguageRuns(
    text,
    preset.typography.uppercaseEnglish
  );
  const measured: MeasuredRun[] = [];
  let total = 0;

  setCanvasLetterSpacing(ctx, letterSpacingPx);
  for (const run of langRuns) {
    const font = buildFontString(run.lang, fontSize, preset, wordOverride);
    ctx.font = font;
    const width = ctx.measureText(run.text).width;
    measured.push({ text: run.text, font, width });
    total += width;
  }

  return { runs: measured, textWidth: total };
}

function drawRuns(
  ctx: CanvasRenderingContext2D,
  runs: MeasuredRun[],
  startX: number,
  y: number,
  mode: 'fill' | 'stroke',
  letterSpacingPx: number
): void {
  let cx = startX;
  setCanvasLetterSpacing(ctx, letterSpacingPx);
  for (const run of runs) {
    ctx.font = run.font;
    if (mode === 'stroke') {
      ctx.strokeText(run.text, cx, y);
    } else {
      ctx.fillText(run.text, cx, y);
    }
    cx += run.width;
  }
}

function createTextGradientFill(
  ctx: CanvasRenderingContext2D,
  stops: readonly string[],
  startX: number,
  width: number,
  fontSize: number,
  addShine: boolean,
  shineProgress: number
): CanvasGradient {
  if (addShine) {
    const grad = ctx.createLinearGradient(
      startX,
      -fontSize * 0.6,
      startX + Math.max(width, 1),
      fontSize * 0.6
    );
    const sPos = clamp(shineProgress * 1.4 - 0.2, 0.05, 0.95);
    const c0 = stops[0] ?? '#FFFFFF';
    const c1 = stops[1] ?? stops[stops.length - 1] ?? '#94A3B8';
    const cLast = stops[stops.length - 1] ?? '#475569';
    grad.addColorStop(0, c0);
    grad.addColorStop(clamp(sPos - 0.16, 0.01, 0.98), c1);
    grad.addColorStop(sPos, '#FFFFFF');
    grad.addColorStop(clamp(sPos + 0.16, 0.02, 0.99), stops[2] ?? c0);
    grad.addColorStop(1, cLast);
    return grad;
  }

  const grad = ctx.createLinearGradient(0, -fontSize * 0.55, 0, fontSize * 0.55);
  const count = Math.max(stops.length, 2);
  stops.forEach((col, i) => {
    grad.addColorStop(i / (count - 1), col);
  });
  return grad;
}

/**
 * Renders a CaptionStylePreset line onto an HTML5 2D Canvas with 1:1 DOM parity
 * for MP4 export across 9:16, 4:5, and 16:9 aspect ratios.
 */
export function drawStyledCaptionLine(
  ctx: CanvasRenderingContext2D,
  line: CaptionLine,
  preset: CaptionStylePreset,
  currentSec: number,
  canvasWidth: number,
  canvasHeight: number
): void {
  if (line.words.length === 0) return;

  // Normalized 1080px base reference scale (matches StyledCaptionPreset)
  const scale = canvasWidth / 1080;
  const { typography, palette, motion, safeArea } = preset;

  const baseFontSize = Math.round(typography.baseFontSizePx * scale);
  const safeLineHeight = ensureSafeSinhalaLineHeight(typography.lineHeight);
  const headroomPx = getSinhalaVerticalHeadroomPx(baseFontSize);
  const letterSpacingPx = (typography.letterSpacingPx ?? 0) * scale;
  const strokeWidthPx = (palette.strokeWidthPx ?? 0) * scale;
  const shadowEnabled = line.shadowEnabled ?? true;
  const wordSpacingEm = line.wordSpacing ?? 0.35;
  const align = line.textAlign ?? 'center';
  const wordLayout = line.wordLayout ?? 'horizontal';
  const sinhalaGuard = line.sinhalaGuard ?? true;

  const isLineBox = hasLineContainerBox(preset);
  const isSliding = Boolean(motion.slidingBox);
  const isMarker = motion.entry === 'marker-swipe';
  const showAccentDivider = Boolean(palette.accentLineColor);

  const keyWordIds = resolveKeyWordIds(line.words);

  const wordGap = Math.max(
    Math.round(baseFontSize * 0.2),
    Math.round(baseFontSize * wordSpacingEm + strokeWidthPx * 1.2)
  );
  const rowGap = Math.max(
    Math.round(baseFontSize * 0.14),
    Math.round(baseFontSize * Math.max(0.15, safeLineHeight - 1.15))
  );

  const lineBoxPadX = isLineBox
    ? Math.round((palette.boxPaddingXPx ?? 20) * scale)
    : (line.backgroundOpacity ?? 0) > 0
      ? Math.round(24 * scale)
      : 0;
  const lineBoxPadY = isLineBox
    ? Math.max(Math.round((palette.boxPaddingYPx ?? 10) * scale), headroomPx)
    : (line.backgroundOpacity ?? 0) > 0
      ? headroomPx
      : 0;

  const maxLinePixelWidth = Math.round(
    canvasWidth * (safeArea.maxWidthPercent / 100)
  );
  const maxContentWidth = Math.max(120, maxLinePixelWidth - lineBoxPadX * 2);

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  // Compute animation state & measure every visible word
  const measuredWords: MeasuredStyledWord[] = [];
  line.words.forEach((word, idx) => {
    const state = computeWordAnimationState({
      word,
      wordIndex: idx,
      words: line.words,
      lineStartSec: line.startSec,
      currentSec,
      preset,
      keyWordIds,
      scale,
    });
    if (!state.visible) return;

    const ws = word.style;
    const baseWordFontSize = state.isKeyWord
      ? Math.round(baseFontSize * typography.keyWordScale)
      : baseFontSize;
    const wordFontSize = resolveWordFontSize(word, baseWordFontSize);

    const effectiveWordLetterSpacing =
      sinhalaGuard && /[\u0D80-\u0DFF]/.test(state.displayText)
        ? 0
        : letterSpacingPx;

    const { runs, textWidth } = measureWordRuns(
      ctx,
      state.displayText,
      wordFontSize,
      preset,
      effectiveWordLetterSpacing,
      ws
    );

    const customBox = ws?.bgColor
      ? getCustomWordBoxPadding(
          word,
          wordFontSize,
          ws.fontFamily ?? typography.sinhalaFont,
          scale,
          sinhalaGuard
        )
      : null;

    const padX = customBox
      ? customBox.padX
      : isSliding && palette.boxColor
        ? Math.round((palette.boxPaddingXPx ?? 14) * scale)
        : isMarker
          ? Math.round((palette.boxPaddingXPx ?? 12) * scale)
          : 0;
    const padY = customBox
      ? Math.max(customBox.padTop, customBox.padBottom)
      : (isSliding && palette.boxColor) || isMarker
        ? Math.max(
            Math.round((palette.boxPaddingYPx ?? 8) * scale),
            Math.ceil(wordFontSize * 0.25)
          )
        : Math.ceil(wordFontSize * 0.14);

    measuredWords.push({
      word,
      index: idx,
      state,
      fontSize: wordFontSize,
      runs,
      textWidth,
      padX,
      padY,
      boxWidth: textWidth + padX * 2,
      boxHeight: Math.round(wordFontSize * safeLineHeight) + padY * 2,
    });
  });

  if (measuredWords.length === 0) {
    ctx.restore();
    return;
  }

  // Wrap measured words into rows (Vertical layout stacks 1 word per row)
  const rows: MeasuredStyledWord[][] = [];
  if (wordLayout === 'vertical') {
    for (const item of measuredWords) {
      rows.push([item]);
    }
  } else {
    let currentRow: MeasuredStyledWord[] = [];
    let currentRowW = 0;

    for (const item of measuredWords) {
      const added = currentRow.length === 0 ? item.boxWidth : wordGap + item.boxWidth;
      if (currentRow.length > 0 && currentRowW + added > maxContentWidth) {
        rows.push(currentRow);
        currentRow = [item];
        currentRowW = item.boxWidth;
      } else {
        currentRow.push(item);
        currentRowW += added;
      }
    }
    if (currentRow.length > 0) rows.push(currentRow);
  }

  const rowWidths = rows.map(
    (r) =>
      r.reduce((sum, it) => sum + it.boxWidth, 0) +
      Math.max(0, r.length - 1) * wordGap
  );
  const rowHeights = rows.map((r) =>
    Math.max(...r.map((it) => it.boxHeight), Math.round(baseFontSize * safeLineHeight))
  );

  const maxRowWidth = Math.max(...rowWidths, 0);
  const totalRowsHeight =
    rowHeights.reduce((sum, h) => sum + h, 0) +
    Math.max(0, rows.length - 1) * rowGap;
  const accentExtraH = showAccentDivider ? Math.round(14 * scale) : 0;

  const containerWidth = maxRowWidth + lineBoxPadX * 2;
  const containerHeight = totalRowsHeight + lineBoxPadY * 2 + accentExtraH;

  const bottomY = canvasHeight * (1 - line.yOffsetPercent / 100);
  const containerTopY = bottomY - containerHeight;
  const sideMargin = canvasWidth * 0.06;

  let containerLeftX = (canvasWidth - containerWidth) / 2;
  if (align === 'left') containerLeftX = sideMargin;
  if (align === 'right') containerLeftX = canvasWidth - sideMargin - containerWidth;

  const containerCenterX = containerLeftX + containerWidth / 2;
  const containerCenterY = containerTopY + containerHeight / 2;

  ctx.save();
  // Apply line-level tilt if line container box has boxTiltDeg (e.g., Tilted Sticker)
  if (isLineBox && palette.boxTiltDeg) {
    ctx.translate(containerCenterX, containerCenterY);
    ctx.rotate((palette.boxTiltDeg * Math.PI) / 180);
    ctx.translate(-containerCenterX, -containerCenterY);
  }

  // Draw line container box (Breaking News Bar, Tilted Sticker, Gradient Type Box, Frosted Glass, Classic Strip)
  if (isLineBox) {
    ctx.save();
    const radius = Math.round((palette.boxRadiusPx ?? 10) * scale);
    if (shadowEnabled && palette.shadowColor) {
      ctx.shadowColor = palette.shadowColor;
      ctx.shadowBlur = (palette.shadowBlurPx ?? 14) * scale;
      ctx.shadowOffsetX = (palette.shadowOffsetXPx ?? 0) * scale;
      ctx.shadowOffsetY = (palette.shadowOffsetYPx ?? 4) * scale;
    }

    if (palette.boxGradient) {
      const grad = ctx.createLinearGradient(
        containerLeftX,
        containerTopY,
        containerLeftX + containerWidth,
        containerTopY + containerHeight
      );
      grad.addColorStop(0, palette.boxGradient[0]);
      grad.addColorStop(1, palette.boxGradient[1]);
      ctx.fillStyle = grad;
    } else if (palette.boxColor) {
      ctx.fillStyle = palette.boxColor;
    }

    drawRoundedRect(
      ctx,
      containerLeftX,
      containerTopY,
      containerWidth,
      containerHeight - accentExtraH,
      radius
    );
    ctx.fill();

    if (palette.boxBorderColor && (palette.boxBorderWidthPx ?? 0) > 0) {
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = palette.boxBorderColor;
      ctx.lineWidth = Math.max(1, (palette.boxBorderWidthPx ?? 1) * scale);
      ctx.stroke();
    }
    ctx.restore();
  } else if ((line.backgroundOpacity ?? 0) > 0 && line.backgroundColor) {
    ctx.save();
    ctx.fillStyle = colorWithAlpha(line.backgroundColor, line.backgroundOpacity ?? 0);
    drawRoundedRect(
      ctx,
      containerLeftX,
      containerTopY,
      containerWidth,
      containerHeight - accentExtraH,
      Math.round(16 * scale)
    );
    ctx.fill();
    ctx.restore();
  }

  // Draw each row & word
  let currentY = containerTopY + lineBoxPadY;

  rows.forEach((row, rIdx) => {
    const rw = rowWidths[rIdx];
    const rh = rowHeights[rIdx];
    let cursorX = containerLeftX + lineBoxPadX + (maxRowWidth - rw) / 2;
    if (align === 'left') cursorX = containerLeftX + lineBoxPadX;
    if (align === 'right')
      cursorX = containerLeftX + lineBoxPadX + (maxRowWidth - rw);

    const rowCenterY = currentY + rh / 2;

    for (const item of row) {
      const { word, state, runs, textWidth, padX, boxWidth, boxHeight, fontSize } =
        item;
      const ws = word.style;
      const wordCenterX = cursorX + boxWidth / 2;

      const hasCustomWordBg = Boolean(ws?.bgColor);
      const hasActivePillBox =
        hasCustomWordBg ||
        (isSliding && Boolean(palette.boxColor) && state.isActive);
      const activePillBgColor = ws?.bgColor ?? palette.boxColor;
      const hasActiveUnderline =
        isSliding && Boolean(palette.underlineColor) && state.isActive;
      const hasMarkerSwipe =
        isMarker && Boolean(palette.boxColor) && state.markerSwipeProgress > 0.01;

      const useKeyGradient =
        !ws?.textColor &&
        Boolean(palette.keyWordGradient) &&
        (state.isKeyWord || state.isActive);
      const useTextGradient =
        !ws?.textColor && !useKeyGradient && Boolean(palette.textGradient);
      const gradientStops = useKeyGradient
        ? palette.keyWordGradient!
        : useTextGradient
          ? palette.textGradient!
          : null;

      const solidFillColor =
        ws?.textColor ??
        (state.isActive && palette.spokenWordColor
          ? state.isKeyWord && palette.keyWordColor && !hasActivePillBox
            ? palette.keyWordColor
            : palette.spokenWordColor
          : state.isKeyWord && palette.keyWordColor && !isSliding
            ? palette.keyWordColor
            : palette.textColor);

      const hasLightWordBox =
        hasActivePillBox && isDarkHexColor(solidFillColor);
      const effectiveStrokeWidth =
        hasLightWordBox || (hasCustomWordBg && !ws?.strokeColor)
          ? 0
          : strokeWidthPx;
      const effectiveStrokeColor = ws?.strokeColor ?? palette.strokeColor ?? '#000000';
      const addShine =
        !ws?.textColor &&
        (motion.ambient === 'chrome-shine' || motion.ambient === 'overlay-shine') &&
        (state.isKeyWord || state.isActive);

      ctx.save();
      ctx.globalAlpha = clamp(state.opacity, 0, 1);

      if (state.blurPx > 0.2 && 'filter' in ctx) {
        ctx.filter = `blur(${state.blurPx.toFixed(1)}px)`;
      }

      ctx.translate(wordCenterX + state.translateX, rowCenterY + state.translateY);
      const totalRot = state.rotateDeg + (ws?.tiltAngle ?? 0);
      if (Math.abs(totalRot) > 0.01) {
        ctx.rotate((totalRot * Math.PI) / 180);
      }
      if (state.scale !== 1) {
        ctx.scale(state.scale, state.scale);
      }

      // Wipe clip rect with generous vertical headroom so tall Sinhala vowels never clip
      if (motion.entry === 'wipe' && state.wipeProgress < 0.999) {
        const clipW = boxWidth * state.wipeProgress;
        ctx.beginPath();
        ctx.rect(
          -boxWidth / 2 - fontSize * 0.2,
          -boxHeight / 2 - fontSize * 0.45,
          clipW + fontSize * 0.3,
          boxHeight + fontSize * 0.9
        );
        ctx.clip();
      }

      const textStartX = -textWidth / 2;

      // Active word sliding pill / custom word pill box background
      if (hasActivePillBox && activePillBgColor) {
        ctx.save();
        const radius = hasCustomWordBg
          ? Math.round((ws?.bgRadiusPx ?? 12) * scale)
          : Math.round((palette.boxRadiusPx ?? 12) * scale);
        if (shadowEnabled) {
          ctx.shadowColor = 'rgba(0,0,0,0.38)';
          ctx.shadowBlur = 14 * scale;
          ctx.shadowOffsetY = 4 * scale;
        }
        ctx.fillStyle = activePillBgColor;
        drawRoundedRect(
          ctx,
          -boxWidth / 2,
          -boxHeight / 2,
          boxWidth,
          boxHeight,
          radius
        );
        ctx.fill();

        if (
          !hasCustomWordBg &&
          palette.boxBorderColor &&
          (palette.boxBorderWidthPx ?? 0) > 0
        ) {
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.strokeStyle = palette.boxBorderColor;
          ctx.lineWidth = Math.max(1, (palette.boxBorderWidthPx ?? 1) * scale);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Red Marker Swipe sweeping bar
      if (hasMarkerSwipe && palette.boxColor) {
        ctx.save();
        const barH = boxHeight * 0.84;
        const barW = boxWidth * state.markerSwipeProgress;
        ctx.fillStyle = palette.boxColor;
        drawRoundedRect(
          ctx,
          -boxWidth / 2,
          -barH / 2,
          barW,
          barH,
          Math.round((palette.boxRadiusPx ?? 6) * scale)
        );
        ctx.fill();
        ctx.restore();
      }

      // Mint Underline active bar
      if (hasActiveUnderline && palette.underlineColor) {
        ctx.save();
        const barH = Math.max(3, Math.round((palette.underlineHeightPx ?? 6) * scale));
        ctx.shadowColor = colorWithAlpha(palette.underlineColor, 0.7);
        ctx.shadowBlur = 12 * scale;
        ctx.fillStyle = palette.underlineColor;
        drawRoundedRect(
          ctx,
          -boxWidth / 2,
          fontSize * 0.44,
          boxWidth,
          barH,
          barH / 2
        );
        ctx.fill();
        ctx.restore();
      }

      // 3D Gold Extrude layered depth stack
      if (motion.ambient === '3d-extrude' && (state.isKeyWord || state.isActive)) {
        const extrudeColors = [
          '#2A0E02',
          '#451A03',
          '#5C2607',
          '#78350F',
          '#92400E',
          '#B45309',
        ];
        ctx.save();
        extrudeColors.forEach((col, i) => {
          const step = extrudeColors.length - i;
          ctx.fillStyle = col;
          if (i === 0) {
            ctx.shadowColor = 'rgba(0,0,0,0.65)';
            ctx.shadowBlur = 20 * scale;
            ctx.shadowOffsetY = 10 * scale;
          } else {
            ctx.shadowBlur = 0;
            ctx.shadowOffsetY = 0;
          }
          drawRuns(
            ctx,
            runs,
            textStartX + step * 1.15 * scale,
            step * 1.55 * scale,
            'fill',
            letterSpacingPx
          );
        });
        ctx.restore();
      }

      // Chromatic RGB Color-Split Crackle layers
      if (motion.ambient === 'color-split') {
        ctx.save();
        ctx.globalAlpha = clamp(state.opacity * 0.78, 0, 1);
        ctx.fillStyle = '#00F0FF';
        drawRuns(
          ctx,
          runs,
          textStartX - state.crackleOffsetX,
          -state.crackleOffsetY,
          'fill',
          letterSpacingPx
        );
        ctx.fillStyle = '#FF0055';
        drawRuns(
          ctx,
          runs,
          textStartX + state.crackleOffsetX,
          state.crackleOffsetY,
          'fill',
          letterSpacingPx
        );
        ctx.restore();
      }

      // Ambient Glow / Breathing-Glow halo passes
      if (
        (motion.ambient === 'glow' || motion.ambient === 'breathing-glow') &&
        palette.shadowColor
      ) {
        const blur = (palette.shadowBlurPx ?? 24) * state.glowPulse * scale;
        const innerAlpha = state.isActive || state.isKeyWord ? 0.65 : 0.35;
        const outerAlpha = state.isActive || state.isKeyWord ? 0.42 : 0.2;

        ctx.save();
        ctx.shadowColor = colorWithAlpha(palette.shadowColor, outerAlpha);
        ctx.shadowBlur = blur * 1.25;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = solidFillColor;
        drawRuns(ctx, runs, textStartX, 0, 'fill', letterSpacingPx);

      // Optional per-word strikethrough bar
      if (ws?.strikethrough) {
        ctx.save();
        const strikeH = Math.max(3, Math.round(fontSize * 0.075));
        ctx.fillStyle = solidFillColor;
        drawRoundedRect(ctx, -textWidth / 2, -strikeH / 2, textWidth, strikeH, strikeH / 2);
        ctx.fill();
        ctx.restore();
      }
        ctx.restore();

        ctx.save();
        ctx.shadowColor = colorWithAlpha(palette.shadowColor, innerAlpha);
        ctx.shadowBlur = blur * 0.5;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = solidFillColor;
        drawRuns(ctx, runs, textStartX, 0, 'fill', letterSpacingPx);

      // Optional per-word strikethrough bar
      if (ws?.strikethrough) {
        ctx.save();
        const strikeH = Math.max(3, Math.round(fontSize * 0.075));
        ctx.fillStyle = solidFillColor;
        drawRoundedRect(ctx, -textWidth / 2, -strikeH / 2, textWidth, strikeH, strikeH / 2);
        ctx.fill();
        ctx.restore();
      }
        ctx.restore();

        if (shadowEnabled) {
          ctx.shadowColor = 'rgba(0,0,0,0.85)';
          ctx.shadowBlur = 5 * scale;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 2 * scale;
        }
      } else if (!hasLightWordBox && motion.ambient !== '3d-extrude') {
        if (shadowEnabled && palette.shadowColor && !isLineBox) {
          ctx.shadowColor = palette.shadowColor;
          ctx.shadowBlur = (palette.shadowBlurPx ?? 12) * scale;
          ctx.shadowOffsetX = (palette.shadowOffsetXPx ?? 0) * scale;
          ctx.shadowOffsetY = (palette.shadowOffsetYPx ?? 4) * scale;
        } else if (shadowEnabled && !isLineBox) {
          ctx.shadowColor = 'rgba(0,0,0,0.72)';
          ctx.shadowBlur = 12 * scale;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 3 * scale;
        }
      }

      // Stroke pass first (paint-order: stroke fill)
      if (effectiveStrokeWidth > 0) {
        ctx.strokeStyle = effectiveStrokeColor;
        ctx.lineWidth = effectiveStrokeWidth * 2;
        drawRuns(ctx, runs, textStartX, 0, 'stroke', letterSpacingPx);
      }

      // Crisp foreground fill pass (solid or gradient/shine)
      if (motion.ambient === 'glow' || motion.ambient === 'breathing-glow') {
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
      }

      if (gradientStops || addShine) {
        ctx.fillStyle = createTextGradientFill(
          ctx,
          gradientStops ?? [solidFillColor, '#FFFFFF', solidFillColor],
          textStartX,
          textWidth,
          fontSize,
          addShine,
          state.shineProgress
        );
      } else {
        ctx.fillStyle = solidFillColor;
      }
      drawRuns(ctx, runs, textStartX, 0, 'fill', letterSpacingPx);

      // Optional per-word strikethrough bar
      if (ws?.strikethrough) {
        ctx.save();
        const strikeH = Math.max(3, Math.round(fontSize * 0.075));
        ctx.fillStyle = solidFillColor;
        drawRoundedRect(ctx, -textWidth / 2, -strikeH / 2, textWidth, strikeH, strikeH / 2);
        ctx.fill();
        ctx.restore();
      }

      // Hot Letter Type animated cursor bar
      if (state.showCursor) {
        ctx.save();
        ctx.shadowColor = palette.keyWordColor ?? '#F97316';
        ctx.shadowBlur = 12 * scale;
        ctx.globalAlpha =
          clamp(state.opacity, 0, 1) *
          (Math.sin(currentSec * 14) > -0.35 ? 1 : 0.25);
        ctx.fillStyle = palette.keyWordColor ?? '#F97316';
        const curW = Math.max(3, Math.round(4 * scale));
        const curH = Math.round(fontSize * 0.92);
        drawRoundedRect(
          ctx,
          textWidth / 2 + Math.round(5 * scale) + padX * 0.2,
          -curH / 2,
          curW,
          curH,
          2
        );
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
      cursorX += boxWidth + wordGap;
    }

    currentY += rh + rowGap;
  });

  // Subtle accent divider bar beneath Trending & Cinematic presets
  if (showAccentDivider && palette.accentLineColor) {
    ctx.save();
    const barW = Math.round(76 * scale);
    const barH = Math.max(2, Math.round(3 * scale));
    let barX = containerCenterX - barW / 2;
    if (align === 'left') barX = containerLeftX + lineBoxPadX;
    if (align === 'right') barX = containerLeftX + containerWidth - lineBoxPadX - barW;
    const barY = containerTopY + containerHeight - barH - Math.round(4 * scale);

    const grad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, colorWithAlpha(palette.accentLineColor, 0.72));
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    drawRoundedRect(ctx, barX, barY, barW, barH, barH / 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
  ctx.restore();
}
