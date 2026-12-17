'use client';

import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { CaptionLine, WordToken } from '@/types/caption';
import {
  computeBilingualLineState,
  resolveBilingualPalette,
  type BilingualTokenFrameState,
} from '@/lib/bilingualAnimationEngine';
import {
  buildPairedFontFamily,
  containsSinhala,
  splitLanguageRuns,
} from '@/lib/sinhalaTextUtils';
import { resolveWordFontSize } from '@/lib/wordStyleUtils';
import { alignToJustify, DEFAULT_WORD_SPACING_EM } from './presetTypes';

interface BilingualAnimationPresetProps {
  line: CaptionLine;
}

/**
 * Renders an intact word with dual-font pairing:
 * - Sinhala runs use the user's selected Sinhala font with letter-spacing: 0 and text-transform: none
 * - English/number runs use Montserrat/Poppins bold display font (optionally uppercased for kinetic blocks)
 * NEVER splits Sinhala strings by character.
 */
const BilingualTokenText: React.FC<{
  text: string;
  sinhalaFont: string;
  englishFont: string;
  uppercaseEnglish: boolean;
  sinhalaGuard: boolean;
  userLetterSpacingPx: number;
}> = ({
  text,
  sinhalaFont,
  englishFont,
  uppercaseEnglish,
  sinhalaGuard,
  userLetterSpacingPx,
}) => {
  const runs = splitLanguageRuns(text, uppercaseEnglish);
  return (
    <>
      {runs.map((run, idx) => {
        const isSi = run.lang === 'si';
        const effectiveLetterSpacing =
          isSi && sinhalaGuard
            ? '0px'
            : isSi
              ? `${userLetterSpacingPx}px`
              : userLetterSpacingPx !== 0
                ? `${userLetterSpacingPx}px`
                : '0.02em';

        return (
          <span
            key={idx}
            style={{
              fontFamily: buildPairedFontFamily(
                run.lang,
                sinhalaFont,
                englishFont
              ),
              letterSpacing: effectiveLetterSpacing,
              textTransform: isSi ? 'none' : uppercaseEnglish ? 'uppercase' : 'none',
            }}
          >
            {run.text}
          </span>
        );
      })}
    </>
  );
};

/**
 * Dedicated Remotion DOM renderer for the 6 Bilingual (Sinhala + English) Animation Styles:
 * 1. strikethrough_cancel
 * 2. horizontal_wipe_bar
 * 3. pill_highlight
 * 4. speech_bubble
 * 5. slanted_block_stack
 * 6. alternating_kinetic_stack (+ optional lower-third banner)
 *
 * Fully supports Horizontal and Vertical word layouts and all 8 bundled Sinhala fonts.
 */
const BilingualAnimationPreset: React.FC<BilingualAnimationPresetProps> = ({
  line,
}) => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const currentSec = frame / fps;
  const scale = width / 1080;

  const lineState = computeBilingualLineState({ line, currentSec, scale });
  const palette = resolveBilingualPalette(line);

  const animation = lineState.animation;
  const wordLayout = line.wordLayout ?? 'horizontal';
  const sinhalaGuard = line.sinhalaGuard ?? true;
  const textAlign = line.textAlign ?? 'center';
  const alignItems = alignToJustify(textAlign);
  const justify = alignToJustify(textAlign);
  const shadowEnabled = line.shadowEnabled ?? true;
  const strokeWidthPx = (line.strokeWidth ?? 0) * scale;
  const fontSize = Math.round(line.fontSize * scale);
  const userLetterSpacingPx = (line.letterSpacing ?? 0) * scale;
  const wordSpacingEm = line.wordSpacing ?? DEFAULT_WORD_SPACING_EM;
  const calloutDir = line.calloutDirection ?? 'bottom';

  const hasAnySinhala = line.words.some((w) => containsSinhala(w.text));
  const safeLineHeight = hasAnySinhala && sinhalaGuard
    ? Math.max(lineState.fontMetrics.lineHeight, line.lineSpacing ?? 1.4)
    : Math.max(1.15, line.lineSpacing ?? 1.35);

  const padTopPx = Math.ceil(
    fontSize *
      (hasAnySinhala && sinhalaGuard ? lineState.fontMetrics.padTopEm : 0.14)
  );
  const padBottomPx = Math.ceil(
    fontSize *
      (hasAnySinhala && sinhalaGuard ? lineState.fontMetrics.padBottomEm : 0.12)
  );
  const padXPx = Math.round(fontSize * 0.34);

  const englishFont =
    animation === 'slanted_block_stack' || animation === 'alternating_kinetic_stack'
      ? 'Montserrat'
      : 'Poppins';
  const uppercaseEnglish =
    animation === 'slanted_block_stack' || animation === 'alternating_kinetic_stack';

  const columnGap = Math.max(
    Math.round(fontSize * 0.18),
    Math.round(fontSize * wordSpacingEm)
  );
  const rowGap = Math.max(
    Math.round(fontSize * 0.14),
    Math.round(fontSize * Math.max(0.14, safeLineHeight - 1.18))
  );

  // ── Render helper for an individual intact word token ──
  const renderToken = (word: WordToken, idx: number, tState: BilingualTokenFrameState) => {
    if (!tState.visible) return null;

    const ws = word.style;
    const tokenFontSize = resolveWordFontSize(word, fontSize);
    const tokenSinhalaFont = ws?.fontFamily ?? line.fontFamily;
    const tokenWeight = ws?.fontWeight ?? 800;
    const tokenBlockWeight = ws?.fontWeight ?? 900;
    const tokenItalic = ws?.italic ? 'italic' : 'normal';
    const tokenStrokeColor = ws?.strokeColor ?? line.strokeColor;

    const tokenPadTop = Math.ceil(
      tokenFontSize *
        (tState.isSinhala && sinhalaGuard ? lineState.fontMetrics.padTopEm : 0.12)
    );
    const tokenPadBottom = Math.ceil(
      tokenFontSize *
        (tState.isSinhala && sinhalaGuard ? lineState.fontMetrics.padBottomEm : 0.1)
    );

    const tokenClassName = tState.isSinhala
      ? 'subtitle-token-si'
      : 'subtitle-token-en';

    const transforms: string[] = [];
    const totalTx = tState.translateX + tState.staggerOffsetX;
    if (totalTx !== 0 || tState.translateY !== 0) {
      transforms.push(
        `translate3d(${totalTx.toFixed(1)}px, ${tState.translateY.toFixed(1)}px, 0)`
      );
    }
    if (tState.rotateDeg !== 0) {
      transforms.push(`rotate(${tState.rotateDeg.toFixed(2)}deg)`);
    }
    if (tState.scale !== 1) {
      transforms.push(`scale(${tState.scale.toFixed(3)})`);
    }

    // 1. STRIKETHROUGH CANCEL
    if (animation === 'strikethrough_cancel') {
      const strikeH = Math.max(4, Math.round(tokenFontSize * 0.08));
      const hasCustomBg = Boolean(ws?.bgColor);
      return (
        <span
          key={word.id}
          className={tokenClassName}
          style={{
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            fontSize: tokenFontSize,
            fontWeight: tokenWeight,
            fontStyle: tokenItalic,
            lineHeight: safeLineHeight,
            color: tState.barTextColor,
            backgroundColor: ws?.bgColor,
            borderRadius: hasCustomBg
              ? Math.round((ws?.bgRadiusPx ?? 12) * scale)
              : undefined,
            opacity: tState.opacity,
            transform: transforms.length ? transforms.join(' ') : undefined,
            paddingTop: tokenPadTop,
            paddingBottom: tokenPadBottom,
            paddingLeft: hasCustomBg
              ? Math.round(tokenFontSize * 0.28)
              : Math.round(tokenFontSize * 0.1),
            paddingRight: hasCustomBg
              ? Math.round(tokenFontSize * 0.28)
              : Math.round(tokenFontSize * 0.1),
            WebkitTextStroke:
              !hasCustomBg && strokeWidthPx > 0
                ? `${strokeWidthPx.toFixed(1)}px ${tokenStrokeColor}`
                : undefined,
            paintOrder: 'stroke fill',
            textShadow:
              !hasCustomBg && shadowEnabled
                ? `0 ${Math.round(4 * scale)}px ${Math.round(14 * scale)}px rgba(0,0,0,0.75)`
                : undefined,
          }}
        >
          <BilingualTokenText
            text={word.text}
            sinhalaFont={tokenSinhalaFont}
            englishFont={englishFont}
            uppercaseEnglish={false}
            sinhalaGuard={sinhalaGuard}
            userLetterSpacingPx={userLetterSpacingPx}
          />
          {tState.hasStrikethrough && tState.strikeProgress > 0.01 && (
            <span
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '-4%',
                top: '52%',
                height: strikeH,
                width: `${(tState.strikeProgress * 108).toFixed(1)}%`,
                transform: 'translateY(-50%) rotate(-1.5deg)',
                backgroundColor: palette.accentColor,
                borderRadius: 999,
                boxShadow: shadowEnabled
                  ? `0 2px ${Math.round(10 * scale)}px rgba(0,0,0,0.55)`
                  : undefined,
                zIndex: 4,
                pointerEvents: 'none',
              }}
            />
          )}
        </span>
      );
    }

    // 2. PILL HIGHLIGHT POP
    if (animation === 'pill_highlight') {
      const hasCustomBg = Boolean(ws?.bgColor);
      const hasPill =
        hasCustomBg || (Boolean(tState.barBgColor) && tState.pillScaleX > 0.01);
      const pillRadius = Math.round((ws?.bgRadiusPx ?? 12) * scale);
      return (
        <span
          key={word.id}
          className={tokenClassName}
          style={{
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            fontSize: tokenFontSize,
            fontWeight: tokenWeight,
            fontStyle: tokenItalic,
            lineHeight: safeLineHeight,
            color: tState.barTextColor,
            opacity: tState.opacity,
            transform: transforms.length ? transforms.join(' ') : undefined,
            paddingTop: Math.max(tokenPadTop, Math.round(8 * scale)),
            paddingBottom: Math.max(tokenPadBottom, Math.round(8 * scale)),
            paddingLeft: Math.round(tokenFontSize * 0.28),
            paddingRight: Math.round(tokenFontSize * 0.28),
          }}
        >
          {hasPill && (
            <span
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: pillRadius,
                background: `linear-gradient(135deg, ${ws?.bgColor ?? tState.barBgColor}, ${ws?.bgColor ?? tState.barBgColor}e6)`,
                transformOrigin: 'center center',
                transform: hasCustomBg
                  ? undefined
                  : `scaleX(${tState.pillScaleX.toFixed(3)}) scale(${tState.pillScale.toFixed(3)})`,
                boxShadow: shadowEnabled
                  ? `0 ${Math.round(6 * scale)}px ${Math.round(18 * scale)}px rgba(0,0,0,0.45)`
                  : undefined,
                zIndex: 0,
              }}
            />
          )}
          <span
            style={{
              position: 'relative',
              zIndex: 2,
              textDecoration: ws?.strikethrough ? 'line-through' : undefined,
              WebkitTextStroke:
                !hasPill && strokeWidthPx > 0
                  ? `${strokeWidthPx.toFixed(1)}px ${tokenStrokeColor}`
                  : undefined,
              paintOrder: 'stroke fill',
              textShadow:
                !hasPill && shadowEnabled
                  ? `0 ${Math.round(3 * scale)}px ${Math.round(12 * scale)}px rgba(0,0,0,0.75)`
                  : undefined,
            }}
          >
            <BilingualTokenText
              text={word.text}
              sinhalaFont={tokenSinhalaFont}
              englishFont={englishFont}
              uppercaseEnglish={false}
              sinhalaGuard={sinhalaGuard}
              userLetterSpacingPx={userLetterSpacingPx}
            />
          </span>
        </span>
      );
    }

    // 3. HORIZONTAL WIPE BAR (Vertical Stacked Bars mode)
    if (animation === 'horizontal_wipe_bar' && wordLayout === 'vertical') {
      const rightInset = Math.round((1 - tState.wipeProgress) * 100);
      return (
        <span
          key={word.id}
          className={tokenClassName}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            fontSize: tokenFontSize,
            fontWeight: tokenWeight,
            fontStyle: tokenItalic,
            lineHeight: safeLineHeight,
            color: tState.barTextColor,
            backgroundColor: tState.barBgColor ?? palette.primaryBg,
            borderRadius: Math.round((ws?.bgRadiusPx ?? 12) * scale),
            paddingTop: Math.max(tokenPadTop, Math.round(10 * scale)),
            paddingBottom: Math.max(tokenPadBottom, Math.round(10 * scale)),
            paddingLeft: padXPx,
            paddingRight: padXPx,
            opacity: tState.opacity,
            transform: transforms.length ? transforms.join(' ') : undefined,
            textDecoration: ws?.strikethrough ? 'line-through' : undefined,
            clipPath:
              rightInset > 0 ? `inset(-32% ${rightInset}% -32% 0%)` : undefined,
            boxShadow: shadowEnabled
              ? `0 ${Math.round(6 * scale)}px ${Math.round(18 * scale)}px rgba(0,0,0,0.42)`
              : undefined,
          }}
        >
          <BilingualTokenText
            text={word.text}
            sinhalaFont={tokenSinhalaFont}
            englishFont={englishFont}
            uppercaseEnglish={false}
            sinhalaGuard={sinhalaGuard}
            userLetterSpacingPx={userLetterSpacingPx}
          />
        </span>
      );
    }

    // 4. SPEECH BUBBLE (Vertical Stacked Callout Bubbles mode)
    if (animation === 'speech_bubble' && wordLayout === 'vertical') {
      const isTailWord =
        idx === line.words.length - 1 || tState.isActive;
      const tailSize = Math.round(12 * scale);
      const bubbleBg = tState.barBgColor ?? palette.primaryBg;
      return (
        <span
          key={word.id}
          className={tokenClassName}
          style={{
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            fontSize: tokenFontSize,
            fontWeight: tokenWeight,
            fontStyle: tokenItalic,
            lineHeight: safeLineHeight,
            color: tState.barTextColor,
            backgroundColor: bubbleBg,
            borderRadius: Math.round((ws?.bgRadiusPx ?? 18) * scale),
            paddingTop: Math.max(tokenPadTop, Math.round(10 * scale)),
            paddingBottom: Math.max(tokenPadBottom, Math.round(10 * scale)),
            paddingLeft: padXPx,
            paddingRight: padXPx,
            opacity: tState.opacity,
            transform: transforms.length ? transforms.join(' ') : undefined,
            textDecoration: ws?.strikethrough ? 'line-through' : undefined,
            boxShadow: shadowEnabled
              ? `0 ${Math.round(8 * scale)}px ${Math.round(22 * scale)}px rgba(0,0,0,0.45)`
              : undefined,
          }}
        >
          <BilingualTokenText
            text={word.text}
            sinhalaFont={tokenSinhalaFont}
            englishFont={englishFont}
            uppercaseEnglish={false}
            sinhalaGuard={sinhalaGuard}
            userLetterSpacingPx={userLetterSpacingPx}
          />
          {isTailWord && (
            <span
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '50%',
                transform: 'translateX(-50%)',
                width: 0,
                height: 0,
                borderLeft: `${tailSize}px solid transparent`,
                borderRight: `${tailSize}px solid transparent`,
                ...(calloutDir === 'top'
                  ? {
                      top: -tailSize + 1,
                      borderBottom: `${tailSize}px solid ${bubbleBg}`,
                    }
                  : {
                      bottom: -tailSize + 1,
                      borderTop: `${tailSize}px solid ${bubbleBg}`,
                    }),
              }}
            />
          )}
        </span>
      );
    }

    // 5. SLANTED BLOCK STACK & 6. ALTERNATING KINETIC STACK
    const isSlanted = animation === 'slanted_block_stack';
    const rightClipPct = isSlanted
      ? Math.round((1 - tState.wipeProgress) * 100)
      : 0;

    return (
      <span
        key={word.id}
        className={tokenClassName}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          fontSize: tokenFontSize,
          fontWeight: tokenBlockWeight,
          fontStyle: tokenItalic,
          lineHeight: safeLineHeight,
          color: tState.barTextColor,
          backgroundColor: tState.barBgColor ?? palette.primaryBg,
          borderRadius: Math.round((ws?.bgRadiusPx ?? (isSlanted ? 3 : 4)) * scale),
          paddingTop: Math.max(tokenPadTop, Math.round(10 * scale)),
          paddingBottom: Math.max(tokenPadBottom, Math.round(10 * scale)),
          paddingLeft: Math.round(tokenFontSize * 0.36),
          paddingRight: Math.round(tokenFontSize * 0.36),
          opacity: tState.opacity,
          transform: transforms.length ? transforms.join(' ') : undefined,
          textDecoration: ws?.strikethrough ? 'line-through' : undefined,
          clipPath:
            isSlanted && rightClipPct > 0
              ? `inset(-35% ${rightClipPct}% -35% 0%)`
              : undefined,
          boxShadow: shadowEnabled
            ? `0 ${Math.round(6 * scale)}px ${Math.round(18 * scale)}px rgba(0,0,0,0.48)`
            : undefined,
        }}
      >
        <BilingualTokenText
          text={word.text}
          sinhalaFont={tokenSinhalaFont}
          englishFont={englishFont}
          uppercaseEnglish={uppercaseEnglish}
          sinhalaGuard={sinhalaGuard}
          userLetterSpacingPx={userLetterSpacingPx}
        />
      </span>
    );
  };

  // ── Container-level Horizontal Wipe Bar (Horizontal Mode) ──
  if (animation === 'horizontal_wipe_bar' && wordLayout === 'horizontal') {
    const rightInset = Math.round((1 - lineState.lineWipeProgress) * 100);
    return (
      <div
        style={{
          display: 'inline-flex',
          flexWrap: 'wrap',
          justifyContent: justify,
          alignItems: 'center',
          columnGap,
          rowGap: Math.round(fontSize * 0.12),
          backgroundColor: palette.primaryBg,
          color: palette.primaryText,
          borderRadius: Math.round(14 * scale),
          paddingTop: Math.max(padTopPx, Math.round(10 * scale)),
          paddingBottom: Math.max(padBottomPx, Math.round(10 * scale)),
          paddingLeft: Math.round(fontSize * 0.45),
          paddingRight: Math.round(fontSize * 0.45),
          clipPath:
            rightInset > 0 ? `inset(-32% ${rightInset}% -32% 0%)` : undefined,
          boxShadow: shadowEnabled
            ? `0 ${Math.round(8 * scale)}px ${Math.round(24 * scale)}px rgba(0,0,0,0.45)`
            : undefined,
        }}
      >
        {line.words.map((word, idx) => {
          const tState = lineState.tokens[idx];
          const isSi = tState.isSinhala;
          return (
            <span
              key={word.id}
              className={isSi ? 'subtitle-token-si' : 'subtitle-token-en'}
              style={{
                fontSize,
                fontWeight: 800,
                lineHeight: safeLineHeight,
                color: tState.barTextColor,
                transform:
                  tState.scale !== 1 ? `scale(${tState.scale.toFixed(3)})` : undefined,
                paddingTop: 0,
                paddingBottom: 0,
              }}
            >
              <BilingualTokenText
                text={word.text}
                sinhalaFont={line.fontFamily}
                englishFont={englishFont}
                uppercaseEnglish={false}
                sinhalaGuard={sinhalaGuard}
                userLetterSpacingPx={userLetterSpacingPx}
              />
            </span>
          );
        })}
      </div>
    );
  }

  // ── Container-level Speech Bubble Callout (Horizontal Mode) ──
  if (animation === 'speech_bubble' && wordLayout === 'horizontal') {
    const tailSize = Math.round(14 * scale);
    return (
      <div
        style={{
          position: 'relative',
          display: 'inline-flex',
          flexWrap: 'wrap',
          justifyContent: justify,
          alignItems: 'center',
          columnGap,
          rowGap: Math.round(fontSize * 0.12),
          backgroundColor: palette.primaryBg,
          color: palette.primaryText,
          borderRadius: Math.round(20 * scale),
          paddingTop: Math.max(padTopPx, Math.round(12 * scale)),
          paddingBottom: Math.max(padBottomPx, Math.round(12 * scale)),
          paddingLeft: Math.round(fontSize * 0.48),
          paddingRight: Math.round(fontSize * 0.48),
          opacity: lineState.bubbleOpacity,
          transform: `translate3d(0, ${lineState.bubbleLiftY.toFixed(1)}px, 0) scale(${lineState.bubbleScale.toFixed(3)})`,
          boxShadow: shadowEnabled
            ? `0 ${Math.round(10 * scale)}px ${Math.round(26 * scale)}px rgba(0,0,0,0.48)`
            : undefined,
        }}
      >
        {line.words.map((word, idx) => {
          const tState = lineState.tokens[idx];
          const isSi = tState.isSinhala;
          return (
            <span
              key={word.id}
              className={isSi ? 'subtitle-token-si' : 'subtitle-token-en'}
              style={{
                fontSize,
                fontWeight: 800,
                lineHeight: safeLineHeight,
                color: tState.barTextColor,
                transform:
                  tState.scale !== 1 ? `scale(${tState.scale.toFixed(3)})` : undefined,
                paddingTop: 0,
                paddingBottom: 0,
              }}
            >
              <BilingualTokenText
                text={word.text}
                sinhalaFont={line.fontFamily}
                englishFont={englishFont}
                uppercaseEnglish={false}
                sinhalaGuard={sinhalaGuard}
                userLetterSpacingPx={userLetterSpacingPx}
              />
            </span>
          );
        })}
        {/* Speech Bubble Pointer Arrow */}
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 0,
            height: 0,
            borderLeft: `${tailSize}px solid transparent`,
            borderRight: `${tailSize}px solid transparent`,
            ...(calloutDir === 'top'
              ? {
                  top: -tailSize + 1,
                  borderBottom: `${tailSize}px solid ${palette.primaryBg}`,
                }
              : {
                  bottom: -tailSize + 1,
                  borderTop: `${tailSize}px solid ${palette.primaryBg}`,
                }),
          }}
        />
      </div>
    );
  }

  // ── Alternating Kinetic Stack: Lower-Third Banner Variant ──
  if (animation === 'alternating_kinetic_stack' && line.lowerThirdBanner) {
    const accentW = Math.round(lineState.lowerThirdAccentProgress * 100);
    return (
      <div
        style={{
          display: 'inline-flex',
          flexDirection: 'column',
          alignItems,
          gap: Math.round(6 * scale),
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            flexDirection: wordLayout === 'vertical' ? 'column' : 'row',
            flexWrap: wordLayout === 'vertical' ? 'nowrap' : 'wrap',
            alignItems: wordLayout === 'vertical' ? alignItems : 'center',
            justifyContent: justify,
            columnGap: Math.round(fontSize * 0.25),
            rowGap: Math.round(fontSize * 0.1),
            backgroundColor: '#FFFFFF',
            color: '#000000',
            borderRadius: Math.round(3 * scale),
            paddingTop: Math.max(padTopPx, Math.round(10 * scale)),
            paddingBottom: Math.max(padBottomPx, Math.round(10 * scale)),
            paddingLeft: Math.round(fontSize * 0.44),
            paddingRight: Math.round(fontSize * 0.44),
            opacity: lineState.bubbleOpacity,
            transform: `translate3d(0, ${lineState.bubbleLiftY.toFixed(1)}px, 0)`,
            boxShadow: shadowEnabled
              ? `0 ${Math.round(8 * scale)}px ${Math.round(22 * scale)}px rgba(0,0,0,0.45)`
              : undefined,
          }}
        >
          {line.words.map((word, idx) => {
            const tState = lineState.tokens[idx];
            if (!tState.visible) return null;
            return (
              <span
                key={word.id}
                className={
                  tState.isSinhala ? 'subtitle-token-si' : 'subtitle-token-en'
                }
                style={{
                  fontSize,
                  fontWeight: 900,
                  lineHeight: safeLineHeight,
                  color: '#000000',
                  opacity: tState.opacity,
                  transform: `translate3d(0, ${tState.translateY.toFixed(1)}px, 0)`,
                  paddingTop: 0,
                  paddingBottom: 0,
                }}
              >
                <BilingualTokenText
                  text={word.text}
                  sinhalaFont={line.fontFamily}
                  englishFont="Montserrat"
                  uppercaseEnglish={true}
                  sinhalaGuard={sinhalaGuard}
                  userLetterSpacingPx={userLetterSpacingPx}
                />
              </span>
            );
          })}
        </div>
        {/* Thin Vibrant Orange Accent Underline Bar */}
        <div
          aria-hidden="true"
          style={{
            width: `${Math.max(0, accentW)}%`,
            minWidth: accentW > 0 ? Math.round(64 * scale) : 0,
            height: Math.max(6, Math.round(8 * scale)),
            backgroundColor: palette.accentColor,
            borderRadius: Math.round(2 * scale),
            alignSelf:
              textAlign === 'left'
                ? 'flex-start'
                : textAlign === 'right'
                  ? 'flex-end'
                  : 'center',
            boxShadow: shadowEnabled
              ? `0 ${Math.round(3 * scale)}px ${Math.round(10 * scale)}px rgba(0,0,0,0.35)`
              : undefined,
          }}
        />
      </div>
    );
  }

  // ── Token-level Horizontal or Vertical Layout (all other styles) ──
  const isVertical = wordLayout === 'vertical';
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: isVertical ? 'column' : 'row',
        flexWrap: isVertical ? 'nowrap' : 'wrap',
        justifyContent: isVertical ? 'center' : justify,
        alignItems: isVertical ? alignItems : 'center',
        columnGap: isVertical ? 0 : columnGap,
        rowGap: isVertical
          ? Math.max(Math.round(fontSize * 0.18), rowGap)
          : rowGap,
        maxWidth: Math.round(width * 0.88),
      }}
    >
      {line.words.map((word, idx) =>
        renderToken(word, idx, lineState.tokens[idx])
      )}
    </div>
  );
};

export default BilingualAnimationPreset;
