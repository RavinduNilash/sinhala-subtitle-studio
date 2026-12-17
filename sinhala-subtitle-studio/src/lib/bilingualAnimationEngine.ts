import {
  BLOCK_THEMES,
  type AnimationStyleId,
  type BlockThemeId,
  type BlockThemeOption,
  type CaptionLine,
} from '@/types/caption';
import {
  clamp,
  easeOutCubic,
  easeOutQuart,
  springOvershoot,
} from '@/lib/captionStyleEngine';
import {
  containsSinhala,
  detectTokenScript,
  getSinhalaFontBoxMetrics,
  resolveKeyWordIds,
} from '@/lib/sinhalaTextUtils';

export function getBlockTheme(themeId?: BlockThemeId): BlockThemeOption {
  return (
    BLOCK_THEMES.find((t) => t.id === themeId) ?? BLOCK_THEMES[0]
  );
}

/**
 * Resolves the effective primary/secondary colors for a bilingual animation line.
 * Honors the chosen BlockTheme while allowing custom highlightColor tweaks.
 */
export function resolveBilingualPalette(line: CaptionLine): {
  theme: BlockThemeOption;
  primaryBg: string;
  primaryText: string;
  secondaryBg: string;
  secondaryText: string;
  accentColor: string;
} {
  const theme = getBlockTheme(line.blockTheme);
  return {
    theme,
    primaryBg: theme.primaryBg,
    primaryText: theme.primaryText,
    secondaryBg: theme.secondaryBg,
    secondaryText: theme.secondaryText,
    accentColor: theme.accentColor,
  };
}

/**
 * Determines which words in a line receive the animated strikethrough bar
 * when `strikethrough_cancel` is active (or manual word strikethrough is set).
 */
export function resolveStrikethroughWordIds(line: CaptionLine): Set<string> {
  const explicit = line.words.filter((w) => w.strikethrough);
  if (explicit.length > 0) {
    return new Set(explicit.map((w) => w.id));
  }
  if (line.strikethroughEnabled) {
    return new Set(line.words.map((w) => w.id));
  }
  if (line.bilingualAnimation === 'strikethrough_cancel' && line.words.length > 0) {
    // Smart default: cross out the first word so the immediately following negation word
    // (e.g. "Video" -> "නෙවෙයි") pairs cleanly underneath or beside it.
    return new Set([line.words[0].id]);
  }
  return new Set();
}

export interface BilingualTokenFrameState {
  visible: boolean;
  isSinhala: boolean;
  script: 'si' | 'en' | 'num';
  isActive: boolean;
  isSpoken: boolean;
  isKeyWord: boolean;
  hasStrikethrough: boolean;
  strikeProgress: number; // 0..1 width of animated cancel bar
  opacity: number;
  scale: number;
  pillScaleX: number; // 0..1 horizontal scale for pill_highlight background
  pillScale: number; // 0.85..1 scale for pill background
  translateX: number; // px
  translateY: number; // px
  rotateDeg: number;
  wipeProgress: number; // 0..1 left-to-right clip wipe
  barBgColor?: string;
  barTextColor: string;
  staggerOffsetX: number; // px horizontal indentation for slanted_block_stack
}

export interface BilingualLineFrameState {
  animation: AnimationStyleId;
  lineWipeProgress: number; // 0..1 for container-level horizontal_wipe_bar
  bubbleLiftY: number; // px for container-level speech_bubble
  bubbleScale: number;
  bubbleOpacity: number;
  lowerThirdAccentProgress: number; // 0..1 for alternating_kinetic_stack lower-third bar
  fontMetrics: {
    lineHeight: number;
    padTopEm: number;
    padBottomEm: number;
  };
  tokens: BilingualTokenFrameState[];
}

/**
 * Pure deterministic 60fps animation calculator for the 6 Bilingual Animation Styles.
 * Shared 1:1 by both Remotion DOM preview (BilingualAnimationPreset) and
 * HTML5 Canvas 2D MP4 export (bilingualCanvasRenderer).
 *
 * CRITICAL INVARIANT: Never splits Sinhala strings by character. Every token is
 * animated strictly as an intact whole word or block strip.
 */
export function computeBilingualLineState(params: {
  line: CaptionLine;
  currentSec: number;
  scale: number;
}): BilingualLineFrameState {
  const { line, currentSec, scale } = params;
  const animation: AnimationStyleId =
    line.bilingualAnimation ?? 'slanted_block_stack';
  const palette = resolveBilingualPalette(line);
  const keyWordIds = resolveKeyWordIds(line.words);
  const strikeIds = resolveStrikethroughWordIds(line);
  const wordLayout = line.wordLayout ?? 'horizontal';
  const timingMode = line.timingMode ?? 'word';
  const tiltBase = line.tiltAngle ?? (animation === 'slanted_block_stack' ? -2 : animation === 'alternating_kinetic_stack' ? -1.5 : 0);
  const fontMetrics = getSinhalaFontBoxMetrics(line.fontFamily);

  const lineElapsed = Math.max(0, currentSec - line.startSec);
  const lineRemaining = Math.max(0, line.endSec - currentSec);

  // Container-level wipe (380ms ease-out for horizontal_wipe_bar)
  const wipeDuration = 0.38;
  const lineWipeProgress = easeOutCubic(clamp(lineElapsed / wipeDuration, 0, 1));

  // Container-level speech bubble lift (translateY: 12px -> 0 + snappy pop)
  const bubbleT = clamp(lineElapsed / 0.22, 0, 1);
  const bubbleSpring = springOvershoot(bubbleT);
  const bubbleLiftY = (1 - easeOutCubic(bubbleT)) * 12 * scale;
  const bubbleScale = 0.86 + 0.14 * bubbleSpring;
  const bubbleOpacity = clamp(lineElapsed / 0.08, 0, 1);

  // Lower-third accent bar wipe for alternating_kinetic_stack
  const lowerThirdAccentProgress = easeOutCubic(
    clamp((lineElapsed - 0.12) / 0.28, 0, 1)
  );

  const wordCount = line.words.length;

  const tokens: BilingualTokenFrameState[] = line.words.map((word, idx) => {
    const isSinhala = containsSinhala(word.text);
    const script = detectTokenScript(word.text);
    const isActive = currentSec >= word.startSec && currentSec < word.endSec;
    const isSpoken = currentSec >= word.startSec;
    const isKeyWord = keyWordIds.has(word.id);
    const hasStrikethrough =
      strikeIds.has(word.id) || Boolean(word.style?.strikethrough);

    const tokenStart =
      timingMode === 'line'
        ? line.startSec
        : idx === 0
          ? Math.min(word.startSec, line.startSec)
          : word.startSec;

    const wordElapsed = currentSec - tokenStart;

    let visible = true;
    let opacity = 1;
    let tokenScale = 1;
    let pillScaleX = 0;
    let pillScale = 1;
    let translateX = 0;
    let translateY = 0;
    let rotateDeg = word.style?.tiltAngle ?? word.tiltAngle ?? 0;
    let wipeProgress = 1;
    let strikeProgress = 0;
    let barBgColor: string | undefined = word.style?.bgColor ?? word.bgColor;
    let barTextColor: string =
      word.style?.textColor ?? word.textColor ?? line.textColor ?? '#FFFFFF';
    let staggerOffsetX = 0;

    switch (animation) {
      case 'strikethrough_cancel': {
        // Reveal each word cleanly when spoken (or all at line start in line mode)
        if (timingMode === 'word' && wordElapsed < 0) {
          visible = false;
          opacity = 0;
          break;
        }
        const entryT = clamp(Math.max(0, wordElapsed) / 0.16, 0, 1);
        const pop = springOvershoot(entryT);
        opacity = clamp(entryT * 2.5, 0, 1);
        tokenScale = 0.85 + 0.15 * pop;
        translateY = (1 - easeOutCubic(entryT)) * 8 * scale;

        if (hasStrikethrough) {
          // Animated horizontal cancel line wipes 0% -> 100% slightly after word pops
          const strikeDelay = 0.08;
          const strikeDur = 0.24;
          const strikeT = clamp((wordElapsed - strikeDelay) / strikeDur, 0, 1);
          strikeProgress = easeOutCubic(strikeT);
          // Slightly soften struck word once crossed out so paired negation pops
          opacity *= 1 - 0.18 * strikeProgress;
          barTextColor = word.textColor ?? line.textColor ?? '#FFFFFF';
        } else {
          // Paired non-struck word pops with crisp highlight contrast
          barTextColor =
            isActive || isKeyWord
              ? (word.textColor ?? line.highlightColor ?? '#FFD93D')
              : (word.textColor ?? line.textColor ?? '#FFFFFF');
          if (isActive) {
            tokenScale *= 1.05;
          }
        }
        break;
      }

      case 'horizontal_wipe_bar': {
        if (wordLayout === 'vertical') {
          // Vertical stacked wiping banners: each word bar wipes smoothly left-to-right
          const barStart =
            timingMode === 'line'
              ? line.startSec + idx * 0.11
              : tokenStart;
          const barElapsed = currentSec - barStart;
          if (barElapsed < 0) {
            visible = false;
            opacity = 0;
            wipeProgress = 0;
            break;
          }
          const t = clamp(barElapsed / 0.36, 0, 1);
          wipeProgress = easeOutCubic(t);
          opacity = clamp(barElapsed / 0.08, 0, 1);
          translateX = (1 - wipeProgress) * -10 * scale;
          barBgColor = word.bgColor ?? palette.primaryBg;
          barTextColor = word.textColor ?? palette.primaryText;
        } else {
          // Horizontal banner wipe: container wipes left-to-right smoothly
          wipeProgress = lineWipeProgress;
          opacity = 1;
          barBgColor = word.bgColor ?? palette.primaryBg;
          barTextColor = word.textColor ?? palette.primaryText;
          if (isActive && timingMode === 'word') {
            tokenScale = 1.04;
          }
        }
        break;
      }

      case 'pill_highlight': {
        // All words stay visible in horizontal mode so the pill pops onto the active/key word;
        // in vertical mode with word timing, words pop sequentially top-to-bottom!
        const shouldHideUpcoming = wordLayout === 'vertical' && timingMode === 'word';
        if (shouldHideUpcoming && wordElapsed < 0) {
          visible = false;
          opacity = 0;
          break;
        }

        const isPillTarget =
          timingMode === 'line' ? isKeyWord : isActive || (isKeyWord && isSpoken);

        if (isPillTarget) {
          const pillElapsed = Math.max(0, currentSec - word.startSec);
          const pillT = clamp(pillElapsed / 0.18, 0, 1);
          const sp = springOvershoot(pillT);
          pillScaleX = easeOutCubic(clamp(pillElapsed / 0.14, 0, 1));
          pillScale = 0.85 + 0.15 * sp;
          tokenScale = 0.94 + 0.08 * sp;
          barBgColor = word.bgColor ?? palette.primaryBg;
          barTextColor = word.textColor ?? palette.primaryText;
        } else {
          pillScaleX = 0;
          pillScale = 0.85;
          barBgColor = undefined;
          barTextColor = word.textColor ?? line.textColor ?? '#FFFFFF';
        }

        if (shouldHideUpcoming) {
          const appearT = clamp(Math.max(0, wordElapsed) / 0.15, 0, 1);
          opacity = clamp(appearT * 2.5, 0, 1);
          translateY = (1 - easeOutCubic(appearT)) * 10 * scale;
        }
        break;
      }

      case 'speech_bubble': {
        if (wordLayout === 'vertical') {
          // Stacked vertical speech bubbles lifting in one by one
          const itemStart =
            timingMode === 'line' ? line.startSec + idx * 0.1 : tokenStart;
          const itemElapsed = currentSec - itemStart;
          if (itemElapsed < 0) {
            visible = false;
            opacity = 0;
            break;
          }
          const t = clamp(itemElapsed / 0.2, 0, 1);
          const sp = springOvershoot(t);
          opacity = clamp(itemElapsed / 0.08, 0, 1);
          translateY = (1 - easeOutCubic(t)) * 12 * scale;
          tokenScale = 0.86 + 0.14 * sp;
          barBgColor =
            word.bgColor ??
            (idx % 2 === 0 ? palette.primaryBg : palette.secondaryBg);
          barTextColor =
            word.textColor ??
            (idx % 2 === 0 ? palette.primaryText : palette.secondaryText);
        } else {
          // Cohesive callout pill container for the line
          opacity = 1;
          barBgColor = word.bgColor ?? palette.primaryBg;
          barTextColor = word.textColor ?? palette.primaryText;
          if (isActive && timingMode === 'word') {
            tokenScale = 1.05;
          }
        }
        break;
      }

      case 'slanted_block_stack': {
        // Video 2: Tilted Dual-Tone Bar Stack (Pure White + Vibrant Orange alternating strips)
        const staggerSec = 0.1; // 100ms stagger (80-120ms spec)
        const itemStart =
          timingMode === 'line'
            ? line.startSec + idx * staggerSec
            : Math.min(tokenStart, line.startSec + idx * 0.12);
        const itemElapsed = currentSec - itemStart;
        if (itemElapsed < 0) {
          visible = false;
          opacity = 0;
          wipeProgress = 0;
          break;
        }

        // Entrance: crisp wipe + translateX(-16px -> 0) over 200ms
        const enterT = clamp(itemElapsed / 0.2, 0, 1);
        const enterEase = easeOutQuart(enterT);

        // Reverse-order collapse exit in the final 220ms
        const exitWindowSec = 0.22;
        const reverseIdx = Math.max(0, wordCount - 1 - idx);
        const exitDurationPerBar = 0.12;
        const exitStartRemaining = exitWindowSec - reverseIdx * 0.045;
        let exitFactor = 1;
        if (lineRemaining < exitStartRemaining && line.endSec - line.startSec > 0.55) {
          const exitProgress = clamp(
            (exitStartRemaining - lineRemaining) / exitDurationPerBar,
            0,
            1
          );
          exitFactor = 1 - easeOutCubic(exitProgress);
        }

        wipeProgress = enterEase * exitFactor;
        opacity = clamp(itemElapsed / 0.06, 0, 1) * exitFactor;
        translateX = (1 - enterEase) * -16 * scale + (1 - exitFactor) * 14 * scale;

        // Alternate primary (White) and secondary (Vibrant Orange) strips
        const isEven = (word.stackOrder ?? idx) % 2 === 0;
        barBgColor =
          word.bgColor ?? (isEven ? palette.primaryBg : palette.secondaryBg);
        barTextColor =
          word.textColor ?? (isEven ? palette.primaryText : palette.secondaryText);

        // Slight dynamic tilt & staggered horizontal indentation
        rotateDeg = word.tiltAngle ?? (isEven ? tiltBase : tiltBase * 0.65);
        staggerOffsetX =
          wordLayout === 'vertical'
            ? (isEven ? -10 : 10) * scale
            : 0;
        if (isActive && timingMode === 'word') {
          tokenScale = 1.03;
        }
        break;
      }

      case 'alternating_kinetic_stack': {
        // Video 2: Beat-Synced Multi-Word Stack (CREATE -> INSPIRE -> NEVER STOP)
        const beatStart =
          timingMode === 'line'
            ? line.startSec + idx * 0.14
            : tokenStart;
        const beatElapsed = currentSec - beatStart;
        if (beatElapsed < 0) {
          visible = false;
          opacity = 0;
          break;
        }

        // Fast 150ms upward settle (translateY: 10px -> 0) + opacity 0 -> 1
        const settleT = clamp(beatElapsed / 0.15, 0, 1);
        const settleEase = easeOutCubic(settleT);
        opacity = settleEase;
        translateY = (1 - settleEase) * 10 * scale;
        tokenScale = isActive ? 1.035 : 1;

        const isEven = (word.stackOrder ?? idx) % 2 === 0;
        if (line.lowerThirdBanner) {
          // Sleek white top bar (Video 2 00:06-00:08)
          barBgColor = word.bgColor ?? '#FFFFFF';
          barTextColor = word.textColor ?? '#000000';
          rotateDeg = word.tiltAngle ?? 0;
        } else {
          barBgColor =
            word.bgColor ?? (isEven ? palette.primaryBg : palette.secondaryBg);
          barTextColor =
            word.textColor ?? (isEven ? palette.primaryText : palette.secondaryText);
          rotateDeg = word.tiltAngle ?? tiltBase;
        }
        break;
      }
    }

    // Honor explicit per-word style overrides on top of preset defaults
    if (word.style?.bgColor) barBgColor = word.style.bgColor;
    if (word.style?.textColor) barTextColor = word.style.textColor;
    if (word.style?.tiltAngle !== undefined) {
      rotateDeg += word.style.tiltAngle;
    }

    return {
      visible,
      isSinhala,
      script,
      isActive,
      isSpoken,
      isKeyWord,
      hasStrikethrough,
      strikeProgress,
      opacity,
      scale: tokenScale,
      pillScaleX,
      pillScale,
      translateX,
      translateY,
      rotateDeg,
      wipeProgress,
      barBgColor,
      barTextColor,
      staggerOffsetX,
    };
  });

  return {
    animation,
    lineWipeProgress,
    bubbleLiftY,
    bubbleScale,
    bubbleOpacity,
    lowerThirdAccentProgress,
    fontMetrics,
    tokens,
  };
}
