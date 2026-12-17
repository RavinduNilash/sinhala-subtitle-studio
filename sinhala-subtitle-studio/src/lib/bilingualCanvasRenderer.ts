import type { CaptionLine, WordToken } from '@/types/caption';
import {
  computeBilingualLineState,
  resolveBilingualPalette,
  type BilingualTokenFrameState,
} from '@/lib/bilingualAnimationEngine';
import { clamp } from '@/lib/captionStyleEngine';
import {
  buildPairedFontFamily,
  containsSinhala,
  splitLanguageRuns,
} from '@/lib/sinhalaTextUtils';
import { resolveWordFontSize } from '@/lib/wordStyleUtils';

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

interface MeasuredTokenRun {
  text: string;
  font: string;
  width: number;
  letterSpacingPx: number;
}

interface MeasuredBilingualToken {
  word: WordToken;
  index: number;
  state: BilingualTokenFrameState;
  tokenFontSize: number;
  runs: MeasuredTokenRun[];
  textWidth: number;
  padX: number;
  padTop: number;
  padBottom: number;
  boxWidth: number;
  boxHeight: number;
}

function measureBilingualRuns(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontSize: number,
  fontWeight: number,
  italic: boolean,
  sinhalaFont: string,
  englishFont: string,
  uppercaseEnglish: boolean,
  sinhalaGuard: boolean,
  userLetterSpacingPx: number
): { runs: MeasuredTokenRun[]; textWidth: number } {
  const langRuns = splitLanguageRuns(text, uppercaseEnglish);
  const runs: MeasuredTokenRun[] = [];
  let totalWidth = 0;

  for (const run of langRuns) {
    const isSi = run.lang === 'si';
    const spacing =
      isSi && sinhalaGuard
        ? 0
        : isSi
          ? userLetterSpacingPx
          : userLetterSpacingPx !== 0
            ? userLetterSpacingPx
            : Math.round(fontSize * 0.02);
    const family = buildPairedFontFamily(run.lang, sinhalaFont, englishFont);
    const font = `${italic ? 'italic ' : ''}${fontWeight} ${fontSize}px ${family}`;
    ctx.font = font;
    setCanvasLetterSpacing(ctx, spacing);
    const width = ctx.measureText(run.text).width;
    runs.push({ text: run.text, font, width, letterSpacingPx: spacing });
    totalWidth += width;
  }

  return { runs, textWidth: totalWidth };
}

function drawBilingualRuns(
  ctx: CanvasRenderingContext2D,
  runs: MeasuredTokenRun[],
  startX: number,
  y: number,
  mode: 'fill' | 'stroke'
): void {
  let cx = startX;
  for (const run of runs) {
    ctx.font = run.font;
    setCanvasLetterSpacing(ctx, run.letterSpacingPx);
    if (mode === 'stroke') {
      ctx.strokeText(run.text, cx, y);
    } else {
      ctx.fillText(run.text, cx, y);
    }
    cx += run.width;
  }
}

/**
 * HTML5 Canvas 2D renderer for the 6 Bilingual Animation Styles with 1:1 parity
 * to BilingualAnimationPreset.tsx for MP4 export across all aspect ratios & fonts.
 */
export function drawBilingualCaptionLine(
  ctx: CanvasRenderingContext2D,
  line: CaptionLine,
  currentSec: number,
  canvasWidth: number,
  canvasHeight: number
): void {
  if (line.words.length === 0) return;

  const scale = canvasWidth / 1080;
  const lineState = computeBilingualLineState({ line, currentSec, scale });
  const palette = resolveBilingualPalette(line);
  const animation = lineState.animation;
  const wordLayout = line.wordLayout ?? 'horizontal';
  const sinhalaGuard = line.sinhalaGuard ?? true;
  const align = line.textAlign ?? 'center';
  const shadowEnabled = line.shadowEnabled ?? true;
  const strokeWidthPx = (line.strokeWidth ?? 0) * scale;
  const fontSize = Math.round(line.fontSize * scale);
  const userLetterSpacingPx = (line.letterSpacing ?? 0) * scale;
  const wordSpacingEm = line.wordSpacing ?? 0.35;
  const calloutDir = line.calloutDirection ?? 'bottom';

  const hasAnySinhala = line.words.some((w) => containsSinhala(w.text));
  const safeLineHeight =
    hasAnySinhala && sinhalaGuard
      ? Math.max(lineState.fontMetrics.lineHeight, line.lineSpacing ?? 1.4)
      : Math.max(1.15, line.lineSpacing ?? 1.35);

  const isBlockStyle =
    animation === 'slanted_block_stack' ||
    animation === 'alternating_kinetic_stack';
  const englishFont = isBlockStyle ? 'Montserrat' : 'Poppins';
  const uppercaseEnglish = isBlockStyle;
  const fontWeight = isBlockStyle ? 900 : 800;

  const isContainerWipe =
    animation === 'horizontal_wipe_bar' && wordLayout === 'horizontal';
  const isContainerBubble =
    animation === 'speech_bubble' && wordLayout === 'horizontal';
  const isLowerThird =
    animation === 'alternating_kinetic_stack' && Boolean(line.lowerThirdBanner);
  const usesContainerBox = isContainerWipe || isContainerBubble || isLowerThird;

  const wordGap = Math.max(
    Math.round(fontSize * 0.18),
    Math.round(fontSize * wordSpacingEm)
  );
  const rowGap = Math.max(
    Math.round(fontSize * 0.16),
    Math.round(fontSize * Math.max(0.16, safeLineHeight - 1.15))
  );

  const sideMargin = canvasWidth * 0.06;
  const containerPadX = usesContainerBox ? Math.round(fontSize * 0.45) : 0;
  const containerPadTop = usesContainerBox
    ? Math.max(
        Math.ceil(fontSize * (hasAnySinhala && sinhalaGuard ? lineState.fontMetrics.padTopEm : 0.14)),
        Math.round(10 * scale)
      )
    : 0;
  const containerPadBottom = usesContainerBox
    ? Math.max(
        Math.ceil(fontSize * (hasAnySinhala && sinhalaGuard ? lineState.fontMetrics.padBottomEm : 0.12)),
        Math.round(10 * scale)
      )
    : 0;
  const maxContentWidth = Math.max(
    140,
    canvasWidth * 0.88 - containerPadX * 2
  );

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const measured: MeasuredBilingualToken[] = [];
  line.words.forEach((word, idx) => {
    const state = lineState.tokens[idx];
    if (!state || !state.visible) return;

    const ws = word.style;
    const tokenFontSize = resolveWordFontSize(word, fontSize);
    const tokenWeight = ws?.fontWeight ?? fontWeight;
    const tokenItalic = Boolean(ws?.italic);
    const tokenSinhalaFont = ws?.fontFamily ?? line.fontFamily;

    const { runs, textWidth } = measureBilingualRuns(
      ctx,
      word.text,
      tokenFontSize,
      tokenWeight,
      tokenItalic,
      tokenSinhalaFont,
      englishFont,
      uppercaseEnglish,
      sinhalaGuard,
      userLetterSpacingPx
    );

    const hasCustomWordBg = Boolean(ws?.bgColor);
    const tokenPadTop = usesContainerBox
      ? 0
      : Math.max(
          Math.ceil(
            tokenFontSize *
              (state.isSinhala && sinhalaGuard
                ? lineState.fontMetrics.padTopEm
                : 0.12)
          ),
          animation === 'strikethrough_cancel' && !hasCustomWordBg
            ? 0
            : Math.round(8 * scale)
        );
    const tokenPadBottom = usesContainerBox
      ? 0
      : Math.max(
          Math.ceil(
            tokenFontSize *
              (state.isSinhala && sinhalaGuard
                ? lineState.fontMetrics.padBottomEm
                : 0.1)
          ),
          animation === 'strikethrough_cancel' && !hasCustomWordBg
            ? 0
            : Math.round(8 * scale)
        );
    const padX = usesContainerBox
      ? 0
      : animation === 'strikethrough_cancel' && !hasCustomWordBg
        ? Math.round(tokenFontSize * 0.1)
        : animation === 'pill_highlight' || hasCustomWordBg
          ? Math.round(tokenFontSize * 0.28)
          : Math.round(tokenFontSize * 0.36);

    measured.push({
      word,
      index: idx,
      state,
      tokenFontSize,
      runs,
      textWidth,
      padX,
      padTop: tokenPadTop,
      padBottom: tokenPadBottom,
      boxWidth: textWidth + padX * 2,
      boxHeight:
        Math.round(tokenFontSize * safeLineHeight) + tokenPadTop + tokenPadBottom,
    });
  });

  if (measured.length === 0) {
    ctx.restore();
    return;
  }

  // Group tokens into rows: Vertical mode = 1 word per row; Horizontal mode = wrap by maxContentWidth
  const rows: MeasuredBilingualToken[][] = [];
  if (wordLayout === 'vertical') {
    for (const item of measured) {
      rows.push([item]);
    }
  } else {
    let currRow: MeasuredBilingualToken[] = [];
    let currW = 0;
    for (const item of measured) {
      const added = currRow.length === 0 ? item.boxWidth : wordGap + item.boxWidth;
      if (currRow.length > 0 && currW + added > maxContentWidth) {
        rows.push(currRow);
        currRow = [item];
        currW = item.boxWidth;
      } else {
        currRow.push(item);
        currW += added;
      }
    }
    if (currRow.length > 0) rows.push(currRow);
  }

  const rowWidths = rows.map(
    (r) =>
      r.reduce((s, it) => s + it.boxWidth, 0) +
      Math.max(0, r.length - 1) * wordGap
  );
  const rowHeights = rows.map((r) =>
    Math.max(...r.map((it) => it.boxHeight), Math.round(fontSize * safeLineHeight))
  );

  const maxRowWidth = Math.max(...rowWidths, 0);
  const totalRowsHeight =
    rowHeights.reduce((s, h) => s + h, 0) + Math.max(0, rows.length - 1) * rowGap;
  const lowerThirdExtraH = isLowerThird ? Math.round(14 * scale) : 0;

  const containerWidth = maxRowWidth + containerPadX * 2;
  const containerHeight =
    totalRowsHeight + containerPadTop + containerPadBottom + lowerThirdExtraH;

  const bottomY = canvasHeight * (1 - line.yOffsetPercent / 100);
  const containerTopY = bottomY - containerHeight;
  let containerLeftX = (canvasWidth - containerWidth) / 2;
  if (align === 'left') containerLeftX = sideMargin;
  if (align === 'right') containerLeftX = canvasWidth - sideMargin - containerWidth;

  const containerCenterX = containerLeftX + containerWidth / 2;
  const containerCenterY = containerTopY + (containerHeight - lowerThirdExtraH) / 2;

  ctx.save();

  // Container-level transforms/clip for horizontal_wipe_bar, speech_bubble, lowerThirdBanner
  if (isContainerWipe) {
    const clipW = containerWidth * lineState.lineWipeProgress;
    ctx.beginPath();
    ctx.rect(
      containerLeftX - fontSize * 0.2,
      containerTopY - fontSize * 0.45,
      clipW + fontSize * 0.25,
      containerHeight + fontSize * 0.9
    );
    ctx.clip();
  }

  if (isContainerBubble || isLowerThird) {
    ctx.globalAlpha = clamp(lineState.bubbleOpacity, 0, 1);
    ctx.translate(containerCenterX, containerCenterY + lineState.bubbleLiftY);
    if (isContainerBubble && lineState.bubbleScale !== 1) {
      ctx.scale(lineState.bubbleScale, lineState.bubbleScale);
    }
    ctx.translate(-containerCenterX, -containerCenterY);
  }

  // Draw container background
  if (usesContainerBox) {
    ctx.save();
    const boxH = containerHeight - lowerThirdExtraH;
    const radius = isLowerThird
      ? Math.round(3 * scale)
      : isContainerBubble
        ? Math.round(20 * scale)
        : Math.round(14 * scale);
    if (shadowEnabled) {
      ctx.shadowColor = 'rgba(0,0,0,0.46)';
      ctx.shadowBlur = 22 * scale;
      ctx.shadowOffsetY = 8 * scale;
    }
    ctx.fillStyle = isLowerThird ? '#FFFFFF' : palette.primaryBg;
    drawRoundedRect(ctx, containerLeftX, containerTopY, containerWidth, boxH, radius);
    ctx.fill();

    // Speech bubble triangular tail
    if (isContainerBubble) {
      const tailSize = Math.round(14 * scale);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.beginPath();
      if (calloutDir === 'top') {
        ctx.moveTo(containerCenterX - tailSize, containerTopY + 1);
        ctx.lineTo(containerCenterX + tailSize, containerTopY + 1);
        ctx.lineTo(containerCenterX, containerTopY - tailSize + 1);
      } else {
        ctx.moveTo(containerCenterX - tailSize, containerTopY + boxH - 1);
        ctx.lineTo(containerCenterX + tailSize, containerTopY + boxH - 1);
        ctx.lineTo(containerCenterX, containerTopY + boxH + tailSize - 1);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Draw rows & tokens
  let currentY = containerTopY + containerPadTop;

  rows.forEach((row, rIdx) => {
    const rw = rowWidths[rIdx];
    const rh = rowHeights[rIdx];
    let cursorX = containerLeftX + containerPadX + (maxRowWidth - rw) / 2;
    if (align === 'left') cursorX = containerLeftX + containerPadX;
    if (align === 'right')
      cursorX = containerLeftX + containerPadX + (maxRowWidth - rw);

    const rowCenterY = currentY + rh / 2;

    for (const item of row) {
      const { word, state, runs, textWidth, boxWidth, boxHeight, tokenFontSize } =
        item;
      const ws = word.style;
      const hasCustomBg = Boolean(ws?.bgColor);
      const centerX = cursorX + boxWidth / 2;
      const textStartX = -textWidth / 2;
      const textOffsetY = (item.padTop - item.padBottom) / 2;

      ctx.save();
      ctx.globalAlpha = clamp(
        (usesContainerBox ? lineState.bubbleOpacity : 1) * state.opacity,
        0,
        1
      );

      ctx.translate(
        centerX + state.translateX + state.staggerOffsetX,
        rowCenterY + state.translateY
      );
      if (state.rotateDeg !== 0) {
        ctx.rotate((state.rotateDeg * Math.PI) / 180);
      }
      if (state.scale !== 1) {
        ctx.scale(state.scale, state.scale);
      }

      // Per-token wipe clip for vertical wipe bars & slanted block stack
      const needsTokenWipe =
        (animation === 'slanted_block_stack' ||
          (animation === 'horizontal_wipe_bar' && wordLayout === 'vertical')) &&
        state.wipeProgress < 0.999;

      if (needsTokenWipe) {
        ctx.beginPath();
        ctx.rect(
          -boxWidth / 2 - tokenFontSize * 0.2,
          -boxHeight / 2 - tokenFontSize * 0.45,
          boxWidth * state.wipeProgress + tokenFontSize * 0.25,
          boxHeight + tokenFontSize * 0.9
        );
        ctx.clip();
      }

      // Token-level pill / strip / speech-bubble background
      if (!usesContainerBox) {
        if (
          animation === 'pill_highlight' &&
          (hasCustomBg || (state.barBgColor && state.pillScaleX > 0.01))
        ) {
          ctx.save();
          if (!hasCustomBg) {
            ctx.scale(state.pillScaleX * state.pillScale, state.pillScale);
          }
          if (shadowEnabled) {
            ctx.shadowColor = 'rgba(0,0,0,0.45)';
            ctx.shadowBlur = 18 * scale;
            ctx.shadowOffsetY = 6 * scale;
          }
          ctx.fillStyle = ws?.bgColor ?? state.barBgColor ?? palette.primaryBg;
          drawRoundedRect(
            ctx,
            -boxWidth / 2,
            -boxHeight / 2,
            boxWidth,
            boxHeight,
            Math.round((ws?.bgRadiusPx ?? 12) * scale)
          );
          ctx.fill();
          ctx.restore();
        } else if (
          animation === 'strikethrough_cancel' &&
          hasCustomBg &&
          ws?.bgColor
        ) {
          ctx.save();
          ctx.fillStyle = ws.bgColor;
          drawRoundedRect(
            ctx,
            -boxWidth / 2,
            -boxHeight / 2,
            boxWidth,
            boxHeight,
            Math.round((ws.bgRadiusPx ?? 12) * scale)
          );
          ctx.fill();
          ctx.restore();
        } else if (
          animation === 'slanted_block_stack' ||
          animation === 'alternating_kinetic_stack' ||
          (animation === 'horizontal_wipe_bar' && wordLayout === 'vertical') ||
          (animation === 'speech_bubble' && wordLayout === 'vertical')
        ) {
          ctx.save();
          const radius = Math.round(
            (ws?.bgRadiusPx ??
              (animation === 'speech_bubble'
                ? 18
                : animation === 'horizontal_wipe_bar'
                  ? 12
                  : 3)) * scale
          );
          if (shadowEnabled) {
            ctx.shadowColor = 'rgba(0,0,0,0.46)';
            ctx.shadowBlur = 18 * scale;
            ctx.shadowOffsetY = 6 * scale;
          }
          ctx.fillStyle = ws?.bgColor ?? state.barBgColor ?? palette.primaryBg;
          drawRoundedRect(
            ctx,
            -boxWidth / 2,
            -boxHeight / 2,
            boxWidth,
            boxHeight,
            radius
          );
          ctx.fill();

          // Tail on vertical speech bubble
          if (
            animation === 'speech_bubble' &&
            (item.index === line.words.length - 1 || state.isActive)
          ) {
            const tail = Math.round(12 * scale);
            ctx.shadowBlur = 0;
            ctx.shadowOffsetY = 0;
            ctx.beginPath();
            if (calloutDir === 'top') {
              ctx.moveTo(-tail, -boxHeight / 2 + 1);
              ctx.lineTo(tail, -boxHeight / 2 + 1);
              ctx.lineTo(0, -boxHeight / 2 - tail + 1);
            } else {
              ctx.moveTo(-tail, boxHeight / 2 - 1);
              ctx.lineTo(tail, boxHeight / 2 - 1);
              ctx.lineTo(0, boxHeight / 2 + tail - 1);
            }
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // Text shadow / stroke when no solid box sits behind the token
      const hasSolidBg =
        usesContainerBox ||
        hasCustomBg ||
        (animation === 'pill_highlight' &&
          Boolean(state.barBgColor) &&
          state.pillScaleX > 0.01) ||
        animation === 'slanted_block_stack' ||
        animation === 'alternating_kinetic_stack' ||
        animation === 'horizontal_wipe_bar' ||
        animation === 'speech_bubble';

      if (!hasSolidBg && shadowEnabled) {
        ctx.shadowColor = 'rgba(0,0,0,0.75)';
        ctx.shadowBlur = 14 * scale;
        ctx.shadowOffsetY = 4 * scale;
      }

      if (!hasSolidBg && strokeWidthPx > 0) {
        ctx.strokeStyle = ws?.strokeColor ?? line.strokeColor;
        ctx.lineWidth = strokeWidthPx * 2;
        drawBilingualRuns(ctx, runs, textStartX, textOffsetY, 'stroke');
      }

      ctx.fillStyle = isLowerThird ? (ws?.textColor ?? '#000000') : state.barTextColor;
      drawBilingualRuns(ctx, runs, textStartX, textOffsetY, 'fill');

      // Animated Strikethrough Cancel Bar (or manual per-word strikethrough)
      if (
        animation === 'strikethrough_cancel' &&
        state.hasStrikethrough &&
        state.strikeProgress > 0.01
      ) {
        ctx.save();
        const barH = Math.max(4, Math.round(tokenFontSize * 0.08));
        const fullW = boxWidth * 1.08;
        const barW = fullW * state.strikeProgress;
        ctx.rotate((-1.5 * Math.PI) / 180);
        if (shadowEnabled) {
          ctx.shadowColor = 'rgba(0,0,0,0.55)';
          ctx.shadowBlur = 10 * scale;
          ctx.shadowOffsetY = 2 * scale;
        }
        ctx.fillStyle = palette.accentColor;
        drawRoundedRect(
          ctx,
          -fullW / 2,
          textOffsetY - barH / 2 + tokenFontSize * 0.02,
          barW,
          barH,
          barH / 2
        );
        ctx.fill();
        ctx.restore();
      } else if (ws?.strikethrough) {
        ctx.save();
        const barH = Math.max(3, Math.round(tokenFontSize * 0.075));
        ctx.fillStyle = isLowerThird ? (ws.textColor ?? '#000000') : state.barTextColor;
        drawRoundedRect(
          ctx,
          -textWidth / 2,
          textOffsetY - barH / 2,
          textWidth,
          barH,
          barH / 2
        );
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
      cursorX += boxWidth + wordGap;
    }

    currentY += rh + rowGap;
  });

  // Lower-third thin vibrant orange accent underline bar
  if (isLowerThird && lineState.lowerThirdAccentProgress > 0.01) {
    ctx.save();
    const barH = Math.max(6, Math.round(8 * scale));
    const barW = Math.max(
      Math.round(64 * scale),
      containerWidth * lineState.lowerThirdAccentProgress
    );
    let barX = containerCenterX - barW / 2;
    if (align === 'left') barX = containerLeftX;
    if (align === 'right') barX = containerLeftX + containerWidth - barW;
    const barY = containerTopY + (containerHeight - lowerThirdExtraH) + Math.round(6 * scale);
    ctx.fillStyle = palette.accentColor;
    drawRoundedRect(ctx, barX, barY, barW, barH, Math.round(2 * scale));
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
  ctx.restore();
}
