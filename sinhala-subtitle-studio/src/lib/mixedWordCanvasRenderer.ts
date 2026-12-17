import type { CaptionLine } from '@/types/caption';
import {
  clamp,
  colorWithAlpha,
  computeWordAnimationState,
  hasLineContainerBox,
  isDarkHexColor,
  resolveEffectivePreset,
} from '@/lib/captionStyleEngine';
import {
  computeBilingualLineState,
  resolveBilingualPalette,
} from '@/lib/bilingualAnimationEngine';
import {
  buildPairedFontFamily,
  containsSinhala,
  ensureSafeSinhalaLineHeight,
  getSinhalaFontBoxMetrics,
  splitLanguageRuns,
} from '@/lib/sinhalaTextUtils';
import {
  buildEffectiveWordLine,
  getCustomWordBoxPadding,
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

interface MeasuredMixedRun {
  text: string;
  font: string;
  width: number;
  letterSpacingPx: number;
}

interface MixedWordRenderItem {
  wordLine: CaptionLine;
  wordIndex: number;
  visible: boolean;
  runs: MeasuredMixedRun[];
  textWidth: number;
  fontSize: number;
  padX: number;
  padTop: number;
  padBottom: number;
  boxWidth: number;
  boxHeight: number;
  // Draw callback centered at (0, 0)
  drawAtOrigin: (ctx: CanvasRenderingContext2D) => void;
}

function measureRuns(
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
): { runs: MeasuredMixedRun[]; textWidth: number } {
  const langRuns = splitLanguageRuns(text, uppercaseEnglish);
  const runs: MeasuredMixedRun[] = [];
  let totalWidth = 0;

  for (const run of langRuns) {
    const isSi = run.lang === 'si';
    const spacing = isSi && sinhalaGuard ? 0 : userLetterSpacingPx;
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

function drawMeasuredRuns(
  ctx: CanvasRenderingContext2D,
  runs: MeasuredMixedRun[],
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
 * Single-pass Canvas 2D renderer for caption lines where individual words have
 * different Bilingual Kinetic Styles, Caption Style Gallery presets, Studio
 * Templates, or custom typography/color overrides.
 */
export function drawMixedWordCaptionLine(
  ctx: CanvasRenderingContext2D,
  line: CaptionLine,
  currentSec: number,
  canvasWidth: number,
  canvasHeight: number
): void {
  if (line.words.length === 0) return;

  const scale = canvasWidth / 1080;
  const wordLayout = line.wordLayout ?? 'horizontal';
  const align = line.textAlign ?? 'center';
  const baseFontSize = Math.round(line.fontSize * scale);
  const wordGap = Math.max(
    Math.round(baseFontSize * 0.2),
    Math.round(baseFontSize * (line.wordSpacing ?? 0.35))
  );
  const rowGap = Math.max(
    Math.round(baseFontSize * 0.16),
    Math.round(baseFontSize * Math.max(0.16, (line.lineSpacing ?? 1.35) - 1.12))
  );
  const sideMargin = canvasWidth * 0.06;
  const maxContentWidth = Math.max(160, canvasWidth * 0.88);

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const items: MixedWordRenderItem[] = [];

  line.words.forEach((rawWord, idx) => {
    const wordLine = buildEffectiveWordLine(line, rawWord, idx);
    const word = wordLine.words[0];
    const ws = word.style;
    const sinhalaGuard = wordLine.sinhalaGuard ?? true;
    const shadowEnabled = wordLine.shadowEnabled ?? true;

    // ── Branch A: Word uses a Bilingual Kinetic Style (6 spec styles) ──
    if (wordLine.bilingualAnimation) {
      const bState = computeBilingualLineState({
        line: wordLine,
        currentSec,
        scale,
      });
      const tState = bState.tokens[0];
      if (!tState || !tState.visible) return;

      const palette = resolveBilingualPalette(wordLine);
      const anim = bState.animation;
      const isBlock =
        anim === 'slanted_block_stack' || anim === 'alternating_kinetic_stack';
      const wFontSize = Math.round(wordLine.fontSize * scale);
      const wWeight = ws?.fontWeight ?? (isBlock ? 900 : 800);
      const wItalic = Boolean(ws?.italic);
      const englishFont = isBlock ? 'Montserrat' : 'Poppins';
      const userTrack = (wordLine.letterSpacing ?? 0) * scale;

      const { runs, textWidth } = measureRuns(
        ctx,
        word.text,
        wFontSize,
        wWeight,
        wItalic,
        wordLine.fontFamily,
        englishFont,
        isBlock,
        sinhalaGuard,
        userTrack
      );

      const safeLh =
        tState.isSinhala && sinhalaGuard
          ? Math.max(bState.fontMetrics.lineHeight, wordLine.lineSpacing ?? 1.4)
          : Math.max(1.15, wordLine.lineSpacing ?? 1.35);
      const padTop = Math.max(
        Math.ceil(
          wFontSize *
            (tState.isSinhala && sinhalaGuard ? bState.fontMetrics.padTopEm : 0.14)
        ),
        anim === 'strikethrough_cancel' ? 0 : Math.round(9 * scale)
      );
      const padBottom = Math.max(
        Math.ceil(
          wFontSize *
            (tState.isSinhala && sinhalaGuard
              ? bState.fontMetrics.padBottomEm
              : 0.12)
        ),
        anim === 'strikethrough_cancel' ? 0 : Math.round(9 * scale)
      );
      const padX =
        anim === 'strikethrough_cancel'
          ? Math.round(wFontSize * 0.12)
          : Math.round(wFontSize * 0.36);
      const boxWidth = textWidth + padX * 2;
      const boxHeight = Math.round(wFontSize * safeLh) + padTop + padBottom;
      const textOffsetY = (padTop - padBottom) / 2;
      const calloutDir = wordLine.calloutDirection ?? 'bottom';
      const strokeW = (wordLine.strokeWidth ?? 0) * scale;

      items.push({
        wordLine,
        wordIndex: idx,
        visible: true,
        runs,
        textWidth,
        fontSize: wFontSize,
        padX,
        padTop,
        padBottom,
        boxWidth,
        boxHeight,
        drawAtOrigin: (c) => {
          c.save();
          const op =
            anim === 'speech_bubble'
              ? clamp(bState.bubbleOpacity * tState.opacity, 0, 1)
              : clamp(tState.opacity, 0, 1);
          c.globalAlpha = op;

          const tx = tState.translateX + tState.staggerOffsetX;
          const ty =
            anim === 'speech_bubble'
              ? bState.bubbleLiftY + tState.translateY
              : tState.translateY;
          c.translate(tx, ty);
          if (tState.rotateDeg !== 0) {
            c.rotate((tState.rotateDeg * Math.PI) / 180);
          }
          const sc =
            anim === 'speech_bubble'
              ? bState.bubbleScale * tState.scale
              : tState.scale;
          if (sc !== 1) c.scale(sc, sc);

          const wipeP =
            anim === 'horizontal_wipe_bar'
              ? bState.lineWipeProgress
              : anim === 'slanted_block_stack'
                ? tState.wipeProgress
                : 1;
          if (wipeP < 0.999) {
            c.beginPath();
            c.rect(
              -boxWidth / 2 - wFontSize * 0.2,
              -boxHeight / 2 - wFontSize * 0.45,
              boxWidth * wipeP + wFontSize * 0.25,
              boxHeight + wFontSize * 0.9
            );
            c.clip();
          }

          const hasBox =
            anim !== 'strikethrough_cancel' &&
            (anim !== 'pill_highlight' ||
              (Boolean(tState.barBgColor) && tState.pillScaleX > 0.01));

          if (hasBox) {
            c.save();
            if (anim === 'pill_highlight') {
              c.scale(tState.pillScaleX * tState.pillScale, tState.pillScale);
            }
            if (shadowEnabled) {
              c.shadowColor = 'rgba(0,0,0,0.45)';
              c.shadowBlur = 18 * scale;
              c.shadowOffsetY = 6 * scale;
            }
            const bgCol =
              anim === 'alternating_kinetic_stack' && wordLine.lowerThirdBanner
                ? '#FFFFFF'
                : (tState.barBgColor ?? palette.primaryBg);
            c.fillStyle = bgCol;
            const rPx = Math.round(
              (anim === 'speech_bubble'
                ? 18
                : anim === 'slanted_block_stack' ||
                    anim === 'alternating_kinetic_stack'
                  ? 3
                  : 12) * scale
            );
            drawRoundedRect(c, -boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight, rPx);
            c.fill();

            if (anim === 'speech_bubble') {
              const tail = Math.round(12 * scale);
              c.shadowBlur = 0;
              c.shadowOffsetY = 0;
              c.beginPath();
              if (calloutDir === 'top') {
                c.moveTo(-tail, -boxHeight / 2 + 1);
                c.lineTo(tail, -boxHeight / 2 + 1);
                c.lineTo(0, -boxHeight / 2 - tail + 1);
              } else {
                c.moveTo(-tail, boxHeight / 2 - 1);
                c.lineTo(tail, boxHeight / 2 - 1);
                c.lineTo(0, boxHeight / 2 + tail - 1);
              }
              c.closePath();
              c.fill();
            }
            c.restore();
          } else if (shadowEnabled) {
            c.shadowColor = 'rgba(0,0,0,0.75)';
            c.shadowBlur = 14 * scale;
            c.shadowOffsetY = 4 * scale;
          }

          if (!hasBox && strokeW > 0) {
            c.strokeStyle = wordLine.strokeColor;
            c.lineWidth = strokeW * 2;
            drawMeasuredRuns(c, runs, -textWidth / 2, textOffsetY, 'stroke');
          }

          c.fillStyle =
            anim === 'alternating_kinetic_stack' && wordLine.lowerThirdBanner
              ? '#000000'
              : tState.barTextColor;
          drawMeasuredRuns(c, runs, -textWidth / 2, textOffsetY, 'fill');

          if (
            anim === 'alternating_kinetic_stack' &&
            wordLine.lowerThirdBanner &&
            bState.lowerThirdAccentProgress > 0.01
          ) {
            c.save();
            const barH = Math.max(5, Math.round(7 * scale));
            const barW = boxWidth * bState.lowerThirdAccentProgress;
            c.fillStyle = palette.accentColor;
            drawRoundedRect(
              c,
              -boxWidth / 2,
              boxHeight / 2 + Math.round(5 * scale),
              barW,
              barH,
              Math.round(2 * scale)
            );
            c.fill();
            c.restore();
          }

          if (
            anim === 'strikethrough_cancel' &&
            tState.hasStrikethrough &&
            tState.strikeProgress > 0.01
          ) {
            c.save();
            const barH = Math.max(4, Math.round(wFontSize * 0.08));
            const fullW = boxWidth * 1.08;
            c.rotate((-1.5 * Math.PI) / 180);
            c.fillStyle = palette.accentColor;
            drawRoundedRect(
              c,
              -fullW / 2,
              textOffsetY - barH / 2,
              fullW * tState.strikeProgress,
              barH,
              barH / 2
            );
            c.fill();
            c.restore();
          }
          c.restore();
        },
      });
      return;
    }

    // ── Branch B: Word uses a Caption Style Gallery Preset (32+ presets) ──
    const effectivePreset = resolveEffectivePreset(wordLine);
    if (effectivePreset) {
      const keyWordIds = new Set<string>(word.isKeyWord ? [word.id] : [word.id]);
      const state = computeWordAnimationState({
        word,
        wordIndex: 0,
        words: [word],
        lineStartSec: wordLine.startSec,
        currentSec,
        preset: effectivePreset,
        keyWordIds,
        scale,
      });
      if (!state.visible) return;

      const { typography, palette, motion } = effectivePreset;
      const wFontSize = Math.round(
        typography.baseFontSizePx *
          scale *
          (word.isKeyWord ? typography.keyWordScale : 1)
      );
      const safeLh = ensureSafeSinhalaLineHeight(typography.lineHeight);
      const wWeight = ws?.fontWeight ?? typography.fontWeight ?? 700;
      const wItalic =
        ws?.italic !== undefined ? ws.italic : Boolean(typography.italic);
      const userTrack = (typography.letterSpacingPx ?? 0) * scale;

      const { runs, textWidth } = measureRuns(
        ctx,
        state.displayText,
        wFontSize,
        wWeight,
        wItalic,
        typography.sinhalaFont,
        typography.englishFont,
        Boolean(typography.uppercaseEnglish),
        sinhalaGuard,
        userTrack
      );

      const isLineBox = hasLineContainerBox(effectivePreset);
      const isSliding = Boolean(motion.slidingBox);
      const isMarker = motion.entry === 'marker-swipe';
      const hasBoxBg =
        isLineBox ||
        (isSliding && Boolean(palette.boxColor) && state.isActive) ||
        (isMarker && Boolean(palette.boxColor) && state.markerSwipeProgress > 0.01);

      const padX =
        isLineBox || (isSliding && palette.boxColor) || isMarker
          ? Math.round((palette.boxPaddingXPx ?? 16) * scale)
          : 0;
      const padTop =
        isLineBox || (isSliding && palette.boxColor) || isMarker
          ? Math.max(
              Math.round((palette.boxPaddingYPx ?? 9) * scale),
              Math.ceil(wFontSize * 0.25)
            )
          : Math.ceil(wFontSize * 0.14);
      const padBottom = padTop;
      const boxWidth = textWidth + padX * 2;
      const boxHeight = Math.round(wFontSize * safeLh) + padTop + padBottom;
      const strokeW = (palette.strokeWidthPx ?? 0) * scale;

      const solidFill =
        state.isActive && palette.spokenWordColor
          ? palette.spokenWordColor
          : palette.keyWordColor ?? palette.textColor;
      const isLightBox = hasBoxBg && isDarkHexColor(solidFill);
      const gradStops = palette.keyWordGradient ?? palette.textGradient ?? null;

      items.push({
        wordLine,
        wordIndex: idx,
        visible: true,
        runs,
        textWidth,
        fontSize: wFontSize,
        padX,
        padTop,
        padBottom,
        boxWidth,
        boxHeight,
        drawAtOrigin: (c) => {
          c.save();
          c.globalAlpha = clamp(state.opacity, 0, 1);
          c.translate(state.translateX, state.translateY);
          const rot =
            state.rotateDeg +
            (isLineBox ? (palette.boxTiltDeg ?? 0) : 0) +
            (ws?.tiltAngle ?? 0);
          if (Math.abs(rot) > 0.01) c.rotate((rot * Math.PI) / 180);
          if (state.scale !== 1) c.scale(state.scale, state.scale);

          if (motion.entry === 'wipe' && state.wipeProgress < 0.999) {
            c.beginPath();
            c.rect(
              -boxWidth / 2 - wFontSize * 0.2,
              -boxHeight / 2 - wFontSize * 0.45,
              boxWidth * state.wipeProgress + wFontSize * 0.3,
              boxHeight + wFontSize * 0.9
            );
            c.clip();
          }

          if (hasBoxBg) {
            c.save();
            const radius = Math.round((palette.boxRadiusPx ?? 10) * scale);
            if (palette.boxGradient) {
              const g = c.createLinearGradient(
                -boxWidth / 2,
                -boxHeight / 2,
                boxWidth / 2,
                boxHeight / 2
              );
              g.addColorStop(0, palette.boxGradient[0]);
              g.addColorStop(1, palette.boxGradient[1]);
              c.fillStyle = g;
            } else if (palette.boxColor) {
              c.fillStyle = palette.boxColor;
            }
            const drawW = isMarker
              ? boxWidth * state.markerSwipeProgress
              : boxWidth;
            drawRoundedRect(
              c,
              -boxWidth / 2,
              -boxHeight / 2,
              drawW,
              boxHeight,
              radius
            );
            c.fill();
            if (palette.boxBorderColor && (palette.boxBorderWidthPx ?? 0) > 0) {
              c.strokeStyle = palette.boxBorderColor;
              c.lineWidth = Math.max(1, (palette.boxBorderWidthPx ?? 1) * scale);
              c.stroke();
            }
            c.restore();
          }

          if (isSliding && palette.underlineColor && state.isActive) {
            c.save();
            const uH = Math.max(3, Math.round((palette.underlineHeightPx ?? 6) * scale));
            c.fillStyle = palette.underlineColor;
            drawRoundedRect(c, -boxWidth / 2, wFontSize * 0.44, boxWidth, uH, uH / 2);
            c.fill();
            c.restore();
          }

          if (
            (motion.ambient === 'glow' || motion.ambient === 'breathing-glow') &&
            palette.shadowColor
          ) {
            c.shadowColor = colorWithAlpha(palette.shadowColor, 0.6);
            c.shadowBlur = (palette.shadowBlurPx ?? 24) * state.glowPulse * scale;
          } else if (shadowEnabled && !isLightBox) {
            c.shadowColor = palette.shadowColor ?? 'rgba(0,0,0,0.7)';
            c.shadowBlur = (palette.shadowBlurPx ?? 12) * scale;
            c.shadowOffsetY = (palette.shadowOffsetYPx ?? 3) * scale;
          }

          if (!isLightBox && strokeW > 0) {
            c.strokeStyle = palette.strokeColor ?? '#000000';
            c.lineWidth = strokeW * 2;
            drawMeasuredRuns(c, runs, -textWidth / 2, 0, 'stroke');
          }

          if (gradStops && gradStops.length >= 2) {
            const g = c.createLinearGradient(0, -wFontSize * 0.55, 0, wFontSize * 0.55);
            gradStops.forEach((col, gi) =>
              g.addColorStop(gi / (gradStops.length - 1), col)
            );
            c.fillStyle = g;
          } else {
            c.fillStyle = solidFill;
          }
          drawMeasuredRuns(c, runs, -textWidth / 2, 0, 'fill');
          c.restore();
        },
      });
      return;
    }

    // ── Branch C: Word uses a Studio Template / Legacy Preset ──
    const isActive = currentSec >= word.startSec && currentSec < word.endSec;
    const hasAppeared = currentSec >= word.startSec;
    if (
      (wordLine.preset === 'pop' ||
        wordLine.preset === 'slideUp' ||
        wordLine.preset === 'typewriter' ||
        wordLine.preset === 'glow') &&
      !hasAppeared
    ) {
      return;
    }

    const wFontSize = Math.round(wordLine.fontSize * scale);
    const isHandwritten = wordLine.preset === 'handwritten';
    const isMonoBox = wordLine.preset === 'monoBox';
    const isSerif = wordLine.preset === 'editorialSerif';
    const wWeight = ws?.fontWeight ?? (isMonoBox ? 500 : 700);
    const wItalic =
      ws?.italic !== undefined ? ws.italic : isHandwritten || isSerif;
    const englishFont = isHandwritten
      ? 'Caveat'
      : isMonoBox
        ? 'Space Mono'
        : isSerif
          ? 'Playfair Display'
          : 'Montserrat';
    const userTrack = (wordLine.letterSpacing ?? 0) * scale;

    const { runs, textWidth } = measureRuns(
      ctx,
      word.text,
      wFontSize,
      wWeight,
      wItalic,
      wordLine.fontFamily,
      englishFont,
      isHandwritten || isMonoBox,
      sinhalaGuard,
      userTrack
    );

    const hasCustomBg = Boolean(ws?.bgColor);
    const bgOp = isMonoBox
      ? (wordLine.backgroundOpacity ?? 0) > 0
        ? (wordLine.backgroundOpacity ?? 1)
        : 1
      : (wordLine.backgroundOpacity ?? 0);
    const showBox =
      hasCustomBg ||
      bgOp > 0 ||
      (wordLine.preset === 'box' && isActive);
    const customBox = hasCustomBg
      ? getCustomWordBoxPadding(word, wFontSize, wordLine.fontFamily, scale, sinhalaGuard)
      : null;
    const siMetrics = getSinhalaFontBoxMetrics(wordLine.fontFamily);
    const hasSi = sinhalaGuard && containsSinhala(word.text);
    const padX = customBox
      ? customBox.padX
      : showBox
        ? Math.round(wFontSize * 0.3)
        : 0;
    const padTop = customBox
      ? customBox.padTop
      : showBox
        ? Math.ceil(wFontSize * (hasSi ? siMetrics.padTopEm : 0.16))
        : Math.ceil(wFontSize * 0.12);
    const padBottom = customBox ? customBox.padBottom : padTop;
    const safeLh = hasSi ? Math.max(1.38, wordLine.lineSpacing ?? 1.38) : 1.25;
    const boxWidth = textWidth + padX * 2;
    const boxHeight = Math.round(wFontSize * safeLh) + padTop + padBottom;
    const strokeW = (wordLine.strokeWidth ?? 2) * scale;
    const fillCol =
      isActive && wordLine.preset !== 'box'
        ? wordLine.highlightColor
        : wordLine.textColor;

    items.push({
      wordLine,
      wordIndex: idx,
      visible: true,
      runs,
      textWidth,
      fontSize: wFontSize,
      padX,
      padTop,
      padBottom,
      boxWidth,
      boxHeight,
      drawAtOrigin: (c) => {
        c.save();
        if (ws?.tiltAngle && Math.abs(ws.tiltAngle) > 0.05) {
          c.rotate((ws.tiltAngle * Math.PI) / 180);
        }
        if (showBox) {
          c.save();
          const boxCol = hasCustomBg
            ? ws!.bgColor!
            : wordLine.preset === 'box' && isActive
              ? wordLine.highlightColor
              : colorWithAlpha(
                  wordLine.backgroundColor ?? (isMonoBox ? '#FFFFFF' : '#000000'),
                  bgOp > 0 ? bgOp : 1
                );
          c.fillStyle = boxCol;
          const rPx = isMonoBox
            ? 0
            : customBox
              ? customBox.radiusPx
              : Math.round(14 * scale);
          drawRoundedRect(c, -boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight, rPx);
          c.fill();
          c.restore();
        }
        if (!showBox && shadowEnabled) {
          c.shadowColor = 'rgba(0,0,0,0.72)';
          c.shadowBlur = 12 * scale;
          c.shadowOffsetY = 3 * scale;
        }
        if (!showBox && strokeW > 0) {
          c.strokeStyle = wordLine.strokeColor;
          c.lineWidth = strokeW * 2;
          drawMeasuredRuns(c, runs, -textWidth / 2, 0, 'stroke');
        }
        c.fillStyle = fillCol;
        drawMeasuredRuns(c, runs, -textWidth / 2, 0, 'fill');

        if (ws?.strikethrough) {
          c.save();
          const strikeH = Math.max(3, Math.round(wFontSize * 0.075));
          c.fillStyle = fillCol;
          drawRoundedRect(c, -textWidth / 2, -strikeH / 2, textWidth, strikeH, strikeH / 2);
          c.fill();
          c.restore();
        }
        c.restore();
      },
    });
  });

  if (items.length === 0) {
    ctx.restore();
    return;
  }

  // Group into rows (Vertical = 1 word per row; Horizontal = wrap by maxContentWidth)
  const rows: MixedWordRenderItem[][] = [];
  if (wordLayout === 'vertical') {
    for (const item of items) rows.push([item]);
  } else {
    let currRow: MixedWordRenderItem[] = [];
    let currW = 0;
    for (const item of items) {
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
    Math.max(...r.map((it) => it.boxHeight), Math.round(baseFontSize * 1.2))
  );
  const maxRowW = Math.max(...rowWidths, 0);
  const totalH =
    rowHeights.reduce((s, h) => s + h, 0) + Math.max(0, rows.length - 1) * rowGap;

  const bottomY = canvasHeight * (1 - line.yOffsetPercent / 100);
  const topY = bottomY - totalH;
  let blockLeftX = (canvasWidth - maxRowW) / 2;
  if (align === 'left') blockLeftX = sideMargin;
  if (align === 'right') blockLeftX = canvasWidth - sideMargin - maxRowW;

  let currentY = topY;
  rows.forEach((row, rIdx) => {
    const rw = rowWidths[rIdx];
    const rh = rowHeights[rIdx];
    let cursorX = blockLeftX + (maxRowW - rw) / 2;
    if (align === 'left') cursorX = blockLeftX;
    if (align === 'right') cursorX = blockLeftX + (maxRowW - rw);
    const rowCenterY = currentY + rh / 2;

    for (const item of row) {
      ctx.save();
      ctx.translate(cursorX + item.boxWidth / 2, rowCenterY);
      item.drawAtOrigin(ctx);
      ctx.restore();
      cursorX += item.boxWidth + wordGap;
    }

    currentY += rh + rowGap;
  });

  ctx.restore();
}
