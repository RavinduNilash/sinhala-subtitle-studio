'use client';

import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { CaptionLine, WordToken } from '@/types/caption';
import type { CaptionStylePreset } from '@/types/captionStyles';
import {
  colorWithAlpha,
  computeWordAnimationState,
  hasLineContainerBox,
  isDarkHexColor,
  isFrostedGlassPreset,
} from '@/lib/captionStyleEngine';
import {
  buildPairedFontFamily,
  ensureSafeSinhalaLineHeight,
  getSinhalaVerticalHeadroomPx,
  resolveKeyWordIds,
  splitLanguageRuns,
} from '@/lib/sinhalaTextUtils';
import {
  getCustomWordBoxPadding,
  resolveWordFontSize,
} from '@/lib/wordStyleUtils';
import { alignToJustify, DEFAULT_WORD_SPACING_EM } from './presetTypes';

interface StyledCaptionPresetProps {
  line: CaptionLine;
  preset: CaptionStylePreset;
}

/**
 * Renders a word's dual-font runs (Sinhala vs English font pairing, with optional
 * English-only uppercase) while keeping Sinhala grapheme clusters intact.
 */
const DualFontWordText: React.FC<{
  text: string;
  sinhalaFont: string;
  englishFont: string;
  uppercaseEnglish?: boolean;
}> = ({ text, sinhalaFont, englishFont, uppercaseEnglish }) => {
  const runs = splitLanguageRuns(text, uppercaseEnglish);
  if (runs.length <= 1) {
    const lang = runs[0]?.lang ?? 'si';
    return (
      <span
        style={{
          fontFamily: buildPairedFontFamily(lang, sinhalaFont, englishFont),
        }}
      >
        {runs[0]?.text ?? text}
      </span>
    );
  }
  return (
    <>
      {runs.map((run, idx) => (
        <span
          key={idx}
          style={{
            fontFamily: buildPairedFontFamily(
              run.lang,
              sinhalaFont,
              englishFont
            ),
          }}
        >
          {run.text}
        </span>
      ))}
    </>
  );
};

function buildGradientCss(
  stops: readonly string[],
  angleDeg = 180,
  shineProgress = 0,
  addShine = false
): string {
  if (addShine) {
    const sPos = Math.round(shineProgress * 140 - 20);
    const c0 = stops[0] ?? '#FFFFFF';
    const cLast = stops[stops.length - 1] ?? '#94A3B8';
    return `linear-gradient(${angleDeg}deg, ${c0} 0%, ${stops[1] ?? cLast} ${Math.max(0, sPos - 18)}%, #FFFFFF ${clampPercent(sPos)}%, ${stops[2] ?? c0} ${Math.min(100, sPos + 18)}%, ${cLast} 100%)`;
  }
  return `linear-gradient(${angleDeg}deg, ${stops.join(', ')})`;
}

function clampPercent(p: number): number {
  return Math.max(0, Math.min(100, p));
}

function build3DExtrudeShadow(scale: number): string {
  const layers: string[] = [];
  const colors = [
    '#B45309',
    '#92400E',
    '#78350F',
    '#5C2607',
    '#451A03',
    '#2A0E02',
  ];
  colors.forEach((col, i) => {
    const step = i + 1;
    const dx = (step * 1.15 * scale).toFixed(1);
    const dy = (step * 1.55 * scale).toFixed(1);
    layers.push(`${dx}px ${dy}px 0 ${col}`);
  });
  layers.push(
    `0 ${(10 * scale).toFixed(1)}px ${(20 * scale).toFixed(1)}px rgba(0,0,0,0.65)`
  );
  return layers.join(', ');
}

function buildWordTextShadow(params: {
  preset: CaptionStylePreset;
  isActive: boolean;
  isKeyWord: boolean;
  glowPulse: number;
  scale: number;
  hasLightWordBox: boolean;
  shadowEnabled: boolean;
}): string | undefined {
  const {
    preset,
    isActive,
    isKeyWord,
    glowPulse,
    scale,
    hasLightWordBox,
    shadowEnabled,
  } = params;
  const { palette, motion } = preset;

  if (motion.ambient === '3d-extrude' && (isKeyWord || isActive)) {
    return build3DExtrudeShadow(scale);
  }

  const parts: string[] = [];

  if (
    (motion.ambient === 'glow' || motion.ambient === 'breathing-glow') &&
    palette.shadowColor
  ) {
    const blur = (palette.shadowBlurPx ?? 24) * glowPulse * scale;
    const glowColor = palette.shadowColor;
    // Crisp dark contrast edge first so Sinhala counters remain clear
    if (shadowEnabled) {
      parts.push(
        `0 ${(2 * scale).toFixed(1)}px ${(5 * scale).toFixed(1)}px rgba(0,0,0,0.85)`
      );
    }
    const innerAlpha = isActive || isKeyWord ? 0.65 : 0.35;
    const outerAlpha = isActive || isKeyWord ? 0.42 : 0.2;
    parts.push(
      `0 0 ${(blur * 0.5).toFixed(1)}px ${colorWithAlpha(glowColor, innerAlpha)}`
    );
    parts.push(
      `0 0 ${(blur * 1.25).toFixed(1)}px ${colorWithAlpha(glowColor, outerAlpha)}`
    );
    return parts.join(', ');
  }

  if (hasLightWordBox) {
    return undefined;
  }

  if (shadowEnabled && palette.shadowColor) {
    const ox = (palette.shadowOffsetXPx ?? 0) * scale;
    const oy = (palette.shadowOffsetYPx ?? 4) * scale;
    const blur = (palette.shadowBlurPx ?? 12) * scale;
    parts.push(
      `${ox.toFixed(1)}px ${oy.toFixed(1)}px ${blur.toFixed(1)}px ${palette.shadowColor}`
    );
  } else if (shadowEnabled && !hasLineContainerBox(preset)) {
    parts.push(
      `0 ${(3 * scale).toFixed(1)}px ${(12 * scale).toFixed(1)}px rgba(0,0,0,0.72)`
    );
  }

  return parts.length > 0 ? parts.join(', ') : undefined;
}

const StyledCaptionPreset: React.FC<StyledCaptionPresetProps> = ({
  line,
  preset,
}) => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const currentSec = frame / fps;

  // Normalized 1080px reference scale across 9:16 (1080), 4:5 (1080), 16:9 (1920)
  const scale = width / 1080;

  const { typography, palette, motion } = preset;
  const baseFontSize = Math.round(typography.baseFontSizePx * scale);
  const safeLineHeight = ensureSafeSinhalaLineHeight(typography.lineHeight);
  const headroomPx = getSinhalaVerticalHeadroomPx(baseFontSize);
  const letterSpacingPx = (typography.letterSpacingPx ?? 0) * scale;
  const strokeWidthPx = (palette.strokeWidthPx ?? 0) * scale;
  const shadowEnabled = line.shadowEnabled ?? true;
  const wordSpacingEm = line.wordSpacing ?? DEFAULT_WORD_SPACING_EM;
  const textAlign = line.textAlign ?? 'center';
  const wordLayout = line.wordLayout ?? 'horizontal';
  const isVerticalLayout = wordLayout === 'vertical';
  const sinhalaGuard = line.sinhalaGuard ?? true;
  const justify = alignToJustify(textAlign);

  const keyWordIds = React.useMemo(
    () => resolveKeyWordIds(line.words),
    [line.words]
  );

  const isLineBox = hasLineContainerBox(preset);
  const isFrosted = isFrostedGlassPreset(preset);
  const isSliding = Boolean(motion.slidingBox);
  const isMarker = motion.entry === 'marker-swipe';
  const showAccentDivider = Boolean(palette.accentLineColor);

  const columnGap = Math.max(
    Math.round(baseFontSize * 0.2),
    Math.round(baseFontSize * wordSpacingEm + strokeWidthPx * 1.2)
  );
  const rowGap = Math.max(
    Math.round(baseFontSize * 0.14),
    Math.round(baseFontSize * Math.max(0.15, safeLineHeight - 1.15))
  );

  // Line-level container box style (Breaking News Bar, Tilted Sticker, Gradient Type Box, Frosted Glass, Classic Strip)
  const lineBoxStyle: React.CSSProperties = {};
  if (isLineBox) {
    const padX = Math.round((palette.boxPaddingXPx ?? 20) * scale);
    const padY = Math.max(
      Math.round((palette.boxPaddingYPx ?? 10) * scale),
      headroomPx
    );
    lineBoxStyle.padding = `${padY}px ${padX}px`;
    lineBoxStyle.borderRadius = `${Math.round((palette.boxRadiusPx ?? 10) * scale)}px`;
    if (palette.boxGradient) {
      lineBoxStyle.background = `linear-gradient(135deg, ${palette.boxGradient[0]}, ${palette.boxGradient[1]})`;
    } else if (palette.boxColor) {
      lineBoxStyle.backgroundColor = palette.boxColor;
    }
    if (palette.boxBorderColor && (palette.boxBorderWidthPx ?? 0) > 0) {
      lineBoxStyle.border = `${Math.max(1, Math.round((palette.boxBorderWidthPx ?? 1) * scale))}px solid ${palette.boxBorderColor}`;
    }
    if (isFrosted) {
      lineBoxStyle.backdropFilter = `blur(${Math.round(14 * scale)}px)`;
      lineBoxStyle.WebkitBackdropFilter = `blur(${Math.round(14 * scale)}px)`;
    }
    if (palette.boxTiltDeg) {
      lineBoxStyle.transform = `rotate(${palette.boxTiltDeg}deg)`;
    }
    if (shadowEnabled && palette.shadowColor) {
      const ox = Math.round((palette.shadowOffsetXPx ?? 0) * scale);
      const oy = Math.round((palette.shadowOffsetYPx ?? 4) * scale);
      const blur = Math.round((palette.shadowBlurPx ?? 14) * scale);
      lineBoxStyle.boxShadow = `${ox}px ${oy}px ${blur}px ${palette.shadowColor}`;
    }
  } else if ((line.backgroundOpacity ?? 0) > 0 && line.backgroundColor) {
    // Allow user's manual Caption Box Opacity slider to add a backdrop even on non-boxed presets
    lineBoxStyle.backgroundColor = colorWithAlpha(
      line.backgroundColor,
      line.backgroundOpacity ?? 0
    );
    lineBoxStyle.padding = `${headroomPx}px ${Math.round(24 * scale)}px`;
    lineBoxStyle.borderRadius = `${Math.round(16 * scale)}px`;
  }

  // Optional subtle accent line above/below for Trending & Cinematic presets
  const accentBarWidth = Math.round(76 * scale);
  const accentBarHeight = Math.max(2, Math.round(3 * scale));

  const renderWord = (word: WordToken, idx: number) => {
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

    if (!state.visible) return null;

    const ws = word.style;
    const baseWordFontSize = state.isKeyWord
      ? Math.round(baseFontSize * typography.keyWordScale)
      : baseFontSize;
    const wordFontSize = resolveWordFontSize(word, baseWordFontSize);
    const effectiveSinhalaFont = ws?.fontFamily ?? typography.sinhalaFont;
    const effectiveFontWeight = ws?.fontWeight ?? typography.fontWeight;
    const effectiveItalic =
      ws?.italic !== undefined ? ws.italic : Boolean(typography.italic);

    const hasCustomWordBg = Boolean(ws?.bgColor);
    const hasActivePillBox =
      hasCustomWordBg || (isSliding && Boolean(palette.boxColor) && state.isActive);
    const activePillBgColor = ws?.bgColor ?? palette.boxColor;
    const hasActiveUnderline =
      isSliding && Boolean(palette.underlineColor) && state.isActive;
    const hasMarkerSwipe =
      isMarker && Boolean(palette.boxColor) && state.markerSwipeProgress > 0.01;

    // Resolve fill color / gradient (explicit per-word textColor takes top priority)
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

    const gradientCss =
      gradientStops || addShine
        ? buildGradientCss(
            gradientStops ?? [solidFillColor, '#FFFFFF', solidFillColor],
            motion.ambient === 'chrome-shine' ? 165 : 135,
            state.shineProgress,
            addShine
          )
        : null;

    const textShadow = buildWordTextShadow({
      preset,
      isActive: state.isActive,
      isKeyWord: state.isKeyWord,
      glowPulse: state.glowPulse,
      scale,
      hasLightWordBox,
      shadowEnabled,
    });

    const customBoxPad = hasCustomWordBg
      ? getCustomWordBoxPadding(
          word,
          wordFontSize,
          effectiveSinhalaFont,
          scale,
          sinhalaGuard
        )
      : null;

    const wordPadX = customBoxPad
      ? customBoxPad.padX
      : isSliding && palette.boxColor
        ? Math.round((palette.boxPaddingXPx ?? 14) * scale)
        : isMarker
          ? Math.round((palette.boxPaddingXPx ?? 12) * scale)
          : 0;
    // Enforce >= 0.25 * fontSize vertical padding headroom for Sinhala vowel signs
    const wordPadTop = customBoxPad
      ? customBoxPad.padTop
      : (isSliding && palette.boxColor) || isMarker
        ? Math.max(
            Math.round((palette.boxPaddingYPx ?? 8) * scale),
            Math.ceil(wordFontSize * 0.25)
          )
        : Math.ceil(wordFontSize * 0.14);
    const wordPadBottom = customBoxPad ? customBoxPad.padBottom : wordPadTop;
    const wordPadY = wordPadTop;

    // Wipe clip-path with generous vertical headroom so tall Sinhala diacritics never clip
    const clipPath =
      motion.entry === 'wipe' && state.wipeProgress < 0.999
        ? `inset(-35% ${Math.round((1 - state.wipeProgress) * 100)}% -35% -10%)`
        : undefined;

    const totalRotateDeg = state.rotateDeg + (ws?.tiltAngle ?? 0);
    const transformParts: string[] = [];
    if (state.translateX !== 0 || state.translateY !== 0) {
      transformParts.push(
        `translate3d(${state.translateX.toFixed(1)}px, ${state.translateY.toFixed(1)}px, 0)`
      );
    }
    if (state.scale !== 1) {
      transformParts.push(`scale(${state.scale.toFixed(3)})`);
    }
    if (Math.abs(totalRotateDeg) > 0.01) {
      transformParts.push(`rotate(${totalRotateDeg.toFixed(2)}deg)`);
    }

    const showColorSplit = motion.ambient === 'color-split';

    const isWordSinhala = /[\u0D80-\u0DFF]/.test(word.text);
    const effectiveWordLetterSpacing =
      isWordSinhala && sinhalaGuard ? 0 : letterSpacingPx;

    const commonTextStyle: React.CSSProperties = {
      fontSize: wordFontSize,
      fontWeight: effectiveFontWeight,
      fontStyle: effectiveItalic ? 'italic' : 'normal',
      lineHeight: safeLineHeight,
      letterSpacing:
        effectiveWordLetterSpacing !== 0
          ? `${effectiveWordLetterSpacing}px`
          : undefined,
      textDecoration: ws?.strikethrough ? 'line-through' : undefined,
      textDecorationThickness: ws?.strikethrough
        ? `${Math.max(3, Math.round(wordFontSize * 0.075))}px`
        : undefined,
      whiteSpace: 'nowrap',
      position: 'relative',
      zIndex: 2,
    };

    const pillBorderStyle =
      hasActivePillBox &&
      !hasCustomWordBg &&
      palette.boxBorderColor &&
      (palette.boxBorderWidthPx ?? 0) > 0
        ? `${Math.max(1, Math.round((palette.boxBorderWidthPx ?? 1) * scale))}px solid ${palette.boxBorderColor}`
        : undefined;

    return (
      <span
        key={word.id}
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          paddingLeft: wordPadX,
          paddingRight: wordPadX,
          paddingTop: wordPadTop,
          paddingBottom: wordPadBottom,
          opacity: state.opacity,
          transform:
            transformParts.length > 0 ? transformParts.join(' ') : undefined,
          filter:
            state.blurPx > 0.2 ? `blur(${state.blurPx.toFixed(1)}px)` : undefined,
          clipPath,
          borderRadius: hasCustomWordBg
            ? `${customBoxPad?.radiusPx ?? Math.round(12 * scale)}px`
            : hasActivePillBox && palette.boxRadiusPx !== undefined
              ? `${Math.round(palette.boxRadiusPx * scale)}px`
              : undefined,
          backgroundColor: hasActivePillBox ? activePillBgColor : undefined,
          border: pillBorderStyle,
          boxShadow:
            hasActivePillBox && shadowEnabled
              ? `0 ${(4 * scale).toFixed(1)}px ${(14 * scale).toFixed(1)}px rgba(0,0,0,0.38)`
              : undefined,
        }}
      >
        {/* Red Marker Swipe animated background bar */}
        {hasMarkerSwipe && (
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 0,
              top: '8%',
              bottom: '8%',
              width: `${Math.round(state.markerSwipeProgress * 100)}%`,
              backgroundColor: palette.boxColor,
              borderRadius: `${Math.round((palette.boxRadiusPx ?? 6) * scale)}px`,
              zIndex: 0,
            }}
          />
        )}

        {/* Mint Underline animated bar */}
        {hasActiveUnderline && palette.underlineColor && (
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: Math.round(wordFontSize * 0.06),
              height: Math.max(
                3,
                Math.round((palette.underlineHeightPx ?? 6) * scale)
              ),
              backgroundColor: palette.underlineColor,
              borderRadius: 999,
              boxShadow: `0 0 ${Math.round(12 * scale)}px ${colorWithAlpha(palette.underlineColor, 0.7)}`,
              zIndex: 1,
            }}
          />
        )}

        {/* Chromatic RGB Color-Split Crackle layers */}
        {showColorSplit && (
          <>
            <span
              aria-hidden="true"
              style={{
                ...commonTextStyle,
                position: 'absolute',
                left: wordPadX,
                top: wordPadY,
                color: '#00F0FF',
                opacity: 0.78,
                transform: `translate(${(-state.crackleOffsetX).toFixed(1)}px, ${(-state.crackleOffsetY).toFixed(1)}px)`,
                zIndex: 1,
                pointerEvents: 'none',
              }}
            >
              <DualFontWordText
                text={state.displayText}
                sinhalaFont={effectiveSinhalaFont}
                englishFont={typography.englishFont}
                uppercaseEnglish={typography.uppercaseEnglish}
              />
            </span>
            <span
              aria-hidden="true"
              style={{
                ...commonTextStyle,
                position: 'absolute',
                left: wordPadX,
                top: wordPadY,
                color: '#FF0055',
                opacity: 0.78,
                transform: `translate(${state.crackleOffsetX.toFixed(1)}px, ${state.crackleOffsetY.toFixed(1)}px)`,
                zIndex: 1,
                pointerEvents: 'none',
              }}
            >
              <DualFontWordText
                text={state.displayText}
                sinhalaFont={effectiveSinhalaFont}
                englishFont={typography.englishFont}
                uppercaseEnglish={typography.uppercaseEnglish}
              />
            </span>
          </>
        )}

        {/* Back stroke / shadow layer when gradient text is used (since background-clip:text hides text-shadow/stroke) */}
        {gradientCss && (effectiveStrokeWidth > 0 || textShadow) && (
          <span
            aria-hidden="true"
            style={{
              ...commonTextStyle,
              position: 'absolute',
              left: wordPadX,
              top: wordPadY,
              color: 'transparent',
              WebkitTextStroke:
                effectiveStrokeWidth > 0
                  ? `${(effectiveStrokeWidth * 1.2).toFixed(1)}px ${effectiveStrokeColor}`
                  : undefined,
              textShadow,
              zIndex: 1,
              pointerEvents: 'none',
            }}
          >
            <DualFontWordText
              text={state.displayText}
              sinhalaFont={typography.sinhalaFont}
              englishFont={typography.englishFont}
              uppercaseEnglish={typography.uppercaseEnglish}
            />
          </span>
        )}

        {/* Primary foreground word glyph */}
        <span
          style={{
            ...commonTextStyle,
            color: gradientCss ? 'transparent' : solidFillColor,
            backgroundImage: gradientCss ?? undefined,
            WebkitBackgroundClip: gradientCss ? 'text' : undefined,
            backgroundClip: gradientCss ? 'text' : undefined,
            WebkitTextStroke:
              !gradientCss && effectiveStrokeWidth > 0
                ? `${effectiveStrokeWidth.toFixed(1)}px ${effectiveStrokeColor}`
                : undefined,
            paintOrder: 'stroke fill',
            textShadow: gradientCss ? undefined : textShadow,
          }}
        >
          <DualFontWordText
            text={state.displayText}
            sinhalaFont={effectiveSinhalaFont}
            englishFont={typography.englishFont}
            uppercaseEnglish={typography.uppercaseEnglish}
          />
        </span>

        {/* Hot Letter Type animated cursor bar */}
        {state.showCursor && (
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block',
              width: Math.max(3, Math.round(4 * scale)),
              height: Math.round(wordFontSize * 0.92),
              marginLeft: Math.round(5 * scale),
              borderRadius: 2,
              backgroundColor: palette.keyWordColor ?? '#F97316',
              boxShadow: `0 0 ${Math.round(12 * scale)}px ${palette.keyWordColor ?? '#F97316'}`,
              opacity: Math.sin(currentSec * 14) > -0.35 ? 1 : 0.25,
              zIndex: 3,
            }}
          />
        )}
      </span>
    );
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems:
          textAlign === 'left'
            ? 'flex-start'
            : textAlign === 'right'
              ? 'flex-end'
              : 'center',
        maxWidth: Math.round(width * (preset.safeArea.maxWidthPercent / 100)),
        margin: '0 auto',
        ...lineBoxStyle,
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: isVerticalLayout ? 'column' : 'row',
          flexWrap: isVerticalLayout ? 'nowrap' : 'wrap',
          justifyContent: isVerticalLayout ? 'center' : justify,
          alignItems: isVerticalLayout ? justify : 'baseline',
          columnGap: isVerticalLayout ? 0 : columnGap,
          rowGap,
          lineHeight: safeLineHeight,
        }}
      >
        {line.words.map((word, idx) => renderWord(word, idx))}
      </div>

      {/* Subtle Capify-style accent line beneath Trending & Cinematic presets */}
      {showAccentDivider && palette.accentLineColor && (
        <div
          aria-hidden="true"
          style={{
            marginTop: Math.round(6 * scale),
            width: accentBarWidth,
            height: accentBarHeight,
            borderRadius: 999,
            background: `linear-gradient(90deg, transparent, ${palette.accentLineColor}, transparent)`,
            opacity: 0.72,
          }}
        />
      )}
    </div>
  );
};

export default StyledCaptionPreset;
