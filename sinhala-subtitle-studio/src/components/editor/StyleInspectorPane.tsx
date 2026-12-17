'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Palette,
  Type,
  Save,
  FolderOpen,
  FileDown,
  FileUp,
  MoveVertical,
  Layers,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Wand2,
  Check,
  Film,
  CheckSquare,
  Minus,
  Plus,
  Loader2,
  UserCheck,
  Rows3,
  Columns3,
  Strikethrough,
  ShieldCheck,
  SlidersHorizontal,
  Contrast,
  Paintbrush,
  RotateCcw,
} from 'lucide-react';
import {
  BILINGUAL_ANIMATION_STYLES,
  BLOCK_THEMES,
  BOTTOM_FADE_SWATCHES,
  DEFAULT_BOTTOM_FADE,
  SINHALA_FONTS,
  type AnimationStyleId,
  type BlockThemeId,
  type BottomFadeConfig,
  type CaptionLine,
  type CaptionStyleConfig,
  type CaptionTextAlign,
  type SinhalaFontFamily,
  type VideoProject,
  type WordLayoutMode,
  type WordStyleOverride,
} from '@/types/caption';
import { containsSinhala } from '@/lib/sinhalaTextUtils';
import type {
  CaptionStylePreset,
  SavedCustomLook,
  TimingMode,
} from '@/types/captionStyles';
import { STYLE_TEMPLATES } from '@/data/styleTemplates';
import {
  presetToLineUpdates,
  resolveEffectivePreset,
} from '@/lib/captionStyleEngine';
import {
  deleteCustomLook,
  loadSavedCustomLooks,
  saveCustomLook,
} from '@/lib/customLooksStorage';
import CaptionStyleGallery from './CaptionStyleGallery';
import {
  buildEffectiveWordLine,
  hasCustomWordStyle,
} from '@/lib/wordStyleUtils';
import { linesToSrt } from '@/lib/srtUtils';
import {
  saveProjectToFirestore,
  loadProjectFromFirestore,
} from '@/lib/firebase';
import {
  subscribeDepthModelStatus,
  type DepthModelStatus,
} from '@/lib/depthSegmentation';

interface StyleInspectorPaneProps {
  project: VideoProject;
  selectedLineIds: string[];
  selectedWordIds: string[];
  showFadeTrimPanel: boolean;
  onToggleFadeTrimPanel: () => void;
  onSelectAllLines: () => void;
  onSelectSingleLine: (id: string) => void;
  onSelectWordInLine: (lineId: string, wordId: string, multi?: boolean) => void;
  onClearWordSelection: () => void;
  onUpdateProject: (updater: (prev: VideoProject) => VideoProject) => void;
  onImportSrtFile: (file: File) => void;
  onImportJsonFile: (file: File) => void;
  onOpenExportModal: () => void;
}

const ALIGN_OPTIONS: Array<{
  value: CaptionTextAlign;
  icon: typeof AlignCenter;
  label: string;
}> = [
  { value: 'left', icon: AlignLeft, label: 'Left' },
  { value: 'center', icon: AlignCenter, label: 'Center' },
  { value: 'right', icon: AlignRight, label: 'Right' },
];

const StyleInspectorPane: React.FC<StyleInspectorPaneProps> = ({
  project,
  selectedLineIds,
  selectedWordIds,
  showFadeTrimPanel,
  onToggleFadeTrimPanel,
  onSelectAllLines,
  onSelectSingleLine,
  onSelectWordInLine,
  onClearWordSelection,
  onUpdateProject,
  onImportSrtFile,
  onImportJsonFile,
  onOpenExportModal,
}) => {
  const srtInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const [appliedAllFeedback, setAppliedAllFeedback] = useState(false);
  const [depthModelStatus, setDepthModelStatus] =
    useState<DepthModelStatus>('idle');
  const [depthModelError, setDepthModelError] = useState<string | null>(null);
  const [savedLooks, setSavedLooks] = useState<SavedCustomLook[]>([]);

  useEffect(() => {
    setSavedLooks(loadSavedCustomLooks());
  }, []);

  useEffect(() => {
    return subscribeDepthModelStatus((status, err) => {
      setDepthModelStatus(status);
      setDepthModelError(err);
    });
  }, []);

  const selectedSet = new Set(selectedLineIds);
  const selectedLines = project.lines.filter((l) => selectedSet.has(l.id));
  const primaryLine = selectedLines[0] ?? null;
  const totalLines = project.lines.length;
  const isAllSelected = totalLines > 0 && selectedLines.length === totalLines;
  const isMultiSelected = selectedLines.length > 1;

  // Word-level target scope inside a single selected line
  const activeSelectedWords =
    primaryLine && !isMultiSelected
      ? primaryLine.words.filter((w) => selectedWordIds.includes(w.id))
      : [];
  const isWordScope = activeSelectedWords.length > 0 && Boolean(primaryLine);
  const primarySelectedWord = activeSelectedWords[0] ?? null;
  const primarySelectedWordIdx =
    primaryLine && primarySelectedWord
      ? primaryLine.words.findIndex((w) => w.id === primarySelectedWord.id)
      : -1;
  const styledWordCountInLine = primaryLine
    ? primaryLine.words.filter(hasCustomWordStyle).length
    : 0;

  // The effective line inspected by EVERY control in the inspector (either the selected word's resolved style or the whole line)
  const effectiveLine =
    isWordScope && primaryLine && primarySelectedWord
      ? buildEffectiveWordLine(
          primaryLine,
          primarySelectedWord,
          Math.max(0, primarySelectedWordIdx)
        )
      : primaryLine;

  /** Update project-level bottom color fade scrim behind captions */
  const updateBottomFade = useCallback(
    (updates: Partial<BottomFadeConfig>) => {
      onUpdateProject((prev) => ({
        ...prev,
        bottomFade: {
          ...(prev.bottomFade ?? DEFAULT_BOTTOM_FADE),
          ...updates,
        },
      }));
    },
    [onUpdateProject]
  );

  /**
   * Scope-aware style updater:
   * - In Word Scope: routes all style, preset, gallery, template, font, size, color,
   *   outline, shadow, box, and tilt changes strictly to the selected word(s)!
   *   Line-only spatial settings (wordLayout, Y position, alignment, word/line spacing,
   *   depth effect, Sinhala guard) still update the parent line cleanly.
   * - In Line / All Scope: updates all selected lines directly.
   */
  const updateSelectedLines = useCallback(
    (updates: Partial<CaptionLine>) => {
      if (selectedLineIds.length === 0) return;

      if (isWordScope && primaryLine) {
        const lineOnlyUpdates: Partial<CaptionLine> = {};
        if ('wordLayout' in updates) lineOnlyUpdates.wordLayout = updates.wordLayout;
        if ('yOffsetPercent' in updates)
          lineOnlyUpdates.yOffsetPercent = updates.yOffsetPercent;
        if ('textAlign' in updates) lineOnlyUpdates.textAlign = updates.textAlign;
        if ('wordSpacing' in updates) lineOnlyUpdates.wordSpacing = updates.wordSpacing;
        if ('lineSpacing' in updates) lineOnlyUpdates.lineSpacing = updates.lineSpacing;
        if ('depthEffect' in updates) lineOnlyUpdates.depthEffect = updates.depthEffect;
        if ('depthThreshold' in updates)
          lineOnlyUpdates.depthThreshold = updates.depthThreshold;
        if ('sinhalaGuard' in updates)
          lineOnlyUpdates.sinhalaGuard = updates.sinhalaGuard;

        const targetWordSet = new Set(selectedWordIds);
        onUpdateProject((prev) => ({
          ...prev,
          lines: prev.lines.map((l) => {
            if (l.id !== primaryLine.id) return l;
            return {
              ...l,
              ...lineOnlyUpdates,
              words: l.words.map((w) => {
                if (!targetWordSet.has(w.id)) return w;
                const nextStyle: WordStyleOverride = { ...(w.style ?? {}) };
                if ('preset' in updates) nextStyle.preset = updates.preset;
                if ('stylePresetId' in updates)
                  nextStyle.stylePresetId = updates.stylePresetId;
                if ('stylePreset' in updates)
                  nextStyle.stylePreset = updates.stylePreset;
                if ('bilingualAnimation' in updates)
                  nextStyle.bilingualAnimation = updates.bilingualAnimation;
                if ('blockTheme' in updates)
                  nextStyle.blockTheme = updates.blockTheme;
                if ('tiltAngle' in updates)
                  nextStyle.tiltAngle = updates.tiltAngle;
                if ('calloutDirection' in updates)
                  nextStyle.calloutDirection = updates.calloutDirection;
                if ('lowerThirdBanner' in updates)
                  nextStyle.lowerThirdBanner = updates.lowerThirdBanner;
                if ('timingMode' in updates)
                  nextStyle.timingMode = updates.timingMode;
                if ('fontFamily' in updates)
                  nextStyle.fontFamily = updates.fontFamily;
                if ('fontSize' in updates) {
                  nextStyle.fontSize = updates.fontSize;
                  nextStyle.fontSizeScale = undefined;
                }
                if ('textColor' in updates) nextStyle.textColor = updates.textColor;
                if ('highlightColor' in updates)
                  nextStyle.highlightColor = updates.highlightColor;
                if ('strokeColor' in updates)
                  nextStyle.strokeColor = updates.strokeColor;
                if ('strokeWidth' in updates)
                  nextStyle.strokeWidth = updates.strokeWidth;
                if ('backgroundColor' in updates)
                  nextStyle.bgColor = updates.backgroundColor;
                if ('backgroundOpacity' in updates) {
                  nextStyle.backgroundOpacity = updates.backgroundOpacity;
                  if (updates.backgroundOpacity === 0) {
                    nextStyle.bgColor = undefined;
                  }
                }
                if ('shadowEnabled' in updates)
                  nextStyle.shadowEnabled = updates.shadowEnabled;
                if ('letterSpacing' in updates)
                  nextStyle.letterSpacing = updates.letterSpacing;
                if ('strikethroughEnabled' in updates)
                  nextStyle.strikethrough = updates.strikethroughEnabled;

                return { ...w, style: nextStyle };
              }),
            };
          }),
        }));
        return;
      }

      const targetIds = new Set(selectedLineIds);
      onUpdateProject((prev) => ({
        ...prev,
        lines: prev.lines.map((l) =>
          targetIds.has(l.id) ? { ...l, ...updates } : l
        ),
      }));
    },
    [isWordScope, primaryLine, selectedLineIds, selectedWordIds, onUpdateProject]
  );

  const resetSelectedWordsStyle = useCallback(() => {
    if (!primaryLine || selectedWordIds.length === 0) return;
    const targetWordSet = new Set(selectedWordIds);
    onUpdateProject((prev) => ({
      ...prev,
      lines: prev.lines.map((l) => {
        if (l.id !== primaryLine.id) return l;
        return {
          ...l,
          words: l.words.map((w) =>
            targetWordSet.has(w.id) ? { ...w, style: undefined } : w
          ),
        };
      }),
    }));
  }, [primaryLine, selectedWordIds, onUpdateProject]);

  const applyTemplateToSelected = useCallback(
    (style: CaptionStyleConfig) => {
      if (selectedLineIds.length === 0) return;
      updateSelectedLines({
        ...style,
        stylePresetId: undefined,
        stylePreset: undefined,
        bilingualAnimation: undefined,
      });
    },
    [selectedLineIds.length, updateSelectedLines]
  );

  const applyCaptionStylePreset = useCallback(
    (preset: CaptionStylePreset) => {
      if (selectedLineIds.length === 0) return;
      updateSelectedLines({
        ...presetToLineUpdates(preset),
        bilingualAnimation: undefined,
      });
    },
    [selectedLineIds.length, updateSelectedLines]
  );

  const applyBilingualAnimationStyle = useCallback(
    (styleId: AnimationStyleId) => {
      if (selectedLineIds.length === 0) return;
      const spec = BILINGUAL_ANIMATION_STYLES.find((s) => s.id === styleId);
      if (!spec) return;
      if (isWordScope) {
        updateSelectedLines({
          bilingualAnimation: styleId,
          stylePresetId: undefined,
          stylePreset: undefined,
          preset: undefined,
          blockTheme: effectiveLine?.blockTheme ?? spec.defaultTheme,
          tiltAngle: spec.defaultTiltDeg,
          timingMode:
            styleId === 'horizontal_wipe_bar' || styleId === 'speech_bubble'
              ? 'line'
              : 'word',
        });
        return;
      }
      updateSelectedLines({
        bilingualAnimation: styleId,
        stylePresetId: undefined,
        stylePreset: undefined,
        wordLayout: primaryLine?.wordLayout ?? spec.defaultLayout,
        blockTheme: primaryLine?.blockTheme ?? spec.defaultTheme,
        tiltAngle: spec.defaultTiltDeg,
        sinhalaGuard: primaryLine?.sinhalaGuard ?? true,
        timingMode:
          styleId === 'horizontal_wipe_bar' || styleId === 'speech_bubble'
            ? 'line'
            : 'word',
        lineSpacing: Math.max(1.38, primaryLine?.lineSpacing ?? 1.4),
        yOffsetPercent: primaryLine?.yOffsetPercent ?? 26,
      });
    },
    [
      selectedLineIds.length,
      isWordScope,
      effectiveLine,
      primaryLine,
      updateSelectedLines,
    ]
  );

  const togglePrimaryWordStrikethrough = useCallback(
    (wordId: string) => {
      if (!primaryLine) return;
      onUpdateProject((prev) => ({
        ...prev,
        lines: prev.lines.map((l) => {
          if (l.id !== primaryLine.id) return l;
          return {
            ...l,
            words: l.words.map((w) =>
              w.id === wordId ? { ...w, strikethrough: !w.strikethrough } : w
            ),
          };
        }),
      }));
    },
    [primaryLine, onUpdateProject]
  );

  const updatePrimaryWordsStyle = useCallback(
    (
      wordIds: string[],
      updater: (prev: WordStyleOverride | undefined) => WordStyleOverride | undefined
    ) => {
      if (!primaryLine || wordIds.length === 0) return;
      const targetWordSet = new Set(wordIds);
      onUpdateProject((prev) => ({
        ...prev,
        lines: prev.lines.map((l) => {
          if (l.id !== primaryLine.id) return l;
          return {
            ...l,
            words: l.words.map((w) => {
              if (!targetWordSet.has(w.id)) return w;
              const nextStyle = updater(w.style);
              return { ...w, style: nextStyle };
            }),
          };
        }),
      }));
    },
    [primaryLine, onUpdateProject]
  );

  const clearPrimaryLineWordStyles = useCallback(() => {
    if (!primaryLine) return;
    onUpdateProject((prev) => ({
      ...prev,
      lines: prev.lines.map((l) => {
        if (l.id !== primaryLine.id) return l;
        return {
          ...l,
          words: l.words.map((w) => ({ ...w, style: undefined })),
        };
      }),
    }));
  }, [primaryLine, onUpdateProject]);

  const handleSaveCurrentLook = useCallback(
    (name: string) => {
      if (!primaryLine) return;
      const resolved = resolveEffectivePreset(primaryLine);
      const basePreset: CaptionStylePreset = resolved ?? {
        id: `custom-${Date.now()}`,
        name,
        family: 'Trending',
        timingMode: primaryLine.timingMode ?? 'word',
        maxWordsPerLine: 4,
        typography: {
          sinhalaFont: primaryLine.fontFamily,
          englishFont: 'Inter',
          baseFontSizePx: primaryLine.fontSize,
          keyWordScale: 1.2,
          fontWeight: 700,
          lineHeight: Math.max(1.3, primaryLine.lineSpacing ?? 1.32),
          letterSpacingPx: primaryLine.letterSpacing ?? 0,
        },
        palette: {
          textColor: primaryLine.textColor,
          spokenWordColor: primaryLine.highlightColor,
          keyWordColor: primaryLine.highlightColor,
          strokeColor: primaryLine.strokeColor,
          strokeWidthPx: primaryLine.strokeWidth ?? 2,
          shadowColor: primaryLine.shadowEnabled
            ? 'rgba(0,0,0,0.72)'
            : undefined,
          shadowBlurPx: primaryLine.shadowEnabled ? 12 : 0,
          shadowOffsetYPx: primaryLine.shadowEnabled ? 3 : 0,
        },
        motion: {
          entry: 'pop',
          durationMs: 170,
          easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
          ambient: 'none',
        },
        safeArea: {
          xPercent: 50,
          yPercent: Math.max(14, Math.min(96, 100 - primaryLine.yOffsetPercent)),
          maxWidthPercent: 78,
        },
      };

      const updated = saveCustomLook(name, {
        ...basePreset,
        safeArea: {
          ...basePreset.safeArea,
          yPercent: Math.max(14, Math.min(96, 100 - primaryLine.yOffsetPercent)),
        },
      });
      setSavedLooks(updated);
    },
    [primaryLine]
  );

  const handleDeleteSavedLook = useCallback((id: string) => {
    setSavedLooks(deleteCustomLook(id));
  }, []);

  const applyPrimaryStyleToAll = useCallback(() => {
    if (!primaryLine) return;
    const sharedStyle: CaptionStyleConfig = {
      preset: primaryLine.preset,
      stylePresetId: primaryLine.stylePresetId,
      stylePreset: primaryLine.stylePreset,
      bilingualAnimation: primaryLine.bilingualAnimation,
      wordLayout: primaryLine.wordLayout ?? 'horizontal',
      blockTheme: primaryLine.blockTheme,
      tiltAngle: primaryLine.tiltAngle,
      sinhalaGuard: primaryLine.sinhalaGuard ?? true,
      strikethroughEnabled: primaryLine.strikethroughEnabled,
      calloutDirection: primaryLine.calloutDirection,
      lowerThirdBanner: primaryLine.lowerThirdBanner,
      timingMode: primaryLine.timingMode,
      fontFamily: primaryLine.fontFamily,
      fontSize: primaryLine.fontSize,
      yOffsetPercent: primaryLine.yOffsetPercent,
      textColor: primaryLine.textColor,
      highlightColor: primaryLine.highlightColor,
      strokeColor: primaryLine.strokeColor,
      strokeWidth: primaryLine.strokeWidth ?? 2,
      backgroundColor: primaryLine.backgroundColor ?? '#000000',
      backgroundOpacity: primaryLine.backgroundOpacity ?? 0,
      shadowEnabled: primaryLine.shadowEnabled ?? true,
      textAlign: primaryLine.textAlign ?? 'center',
      wordSpacing: primaryLine.wordSpacing ?? 0.35,
      letterSpacing: primaryLine.letterSpacing ?? 0,
      lineSpacing: primaryLine.lineSpacing ?? 1.25,
      depthEffect: primaryLine.depthEffect ?? false,
      depthThreshold: primaryLine.depthThreshold ?? 0.45,
    };

    onUpdateProject((prev) => ({
      ...prev,
      lines: prev.lines.map((l) => ({ ...l, ...sharedStyle })),
    }));
    setAppliedAllFeedback(true);
    window.setTimeout(() => setAppliedAllFeedback(false), 1800);
  }, [primaryLine, onUpdateProject]);

  const handleSrtImport = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) onImportSrtFile(file);
      if (srtInputRef.current) srtInputRef.current.value = '';
    },
    [onImportSrtFile]
  );

  const handleJsonImport = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) onImportJsonFile(file);
      if (jsonInputRef.current) jsonInputRef.current.value = '';
    },
    [onImportJsonFile]
  );

  const handleSrtExport = useCallback(() => {
    const srt = linesToSrt(project.lines);
    const blob = new Blob([srt], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.title || 'subtitles'}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  }, [project]);

  const handleJsonDownload = useCallback(() => {
    const json = JSON.stringify(project, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.title || 'project'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [project]);

  const handleFirebaseSave = useCallback(async () => {
    const ok = await saveProjectToFirestore(project);
    if (ok) {
      alert('Project saved to Firebase!');
    } else {
      alert('Firebase not configured or save failed.');
    }
  }, [project]);

  const handleFirebaseLoad = useCallback(async () => {
    const id = prompt('Enter project ID to load:');
    if (!id) return;
    const loaded = await loadProjectFromFirestore(id);
    if (loaded) {
      onUpdateProject(() => loaded);
    } else {
      alert('Project not found or Firebase not configured.');
    }
  }, [onUpdateProject]);

  const bottomFade: BottomFadeConfig = project.bottomFade ?? DEFAULT_BOTTOM_FADE;
  const strokeWidth = effectiveLine?.strokeWidth ?? 2;
  const bgOpacity = effectiveLine?.backgroundOpacity ?? 0;
  const bgColor = effectiveLine?.backgroundColor ?? '#000000';
  const shadowEnabled = effectiveLine?.shadowEnabled ?? true;
  const textAlign = primaryLine?.textAlign ?? 'center';
  const wordLayout: WordLayoutMode = primaryLine?.wordLayout ?? 'horizontal';
  const bilingualAnimation = effectiveLine?.bilingualAnimation;
  const blockTheme: BlockThemeId = effectiveLine?.blockTheme ?? 'kinetic_orange';
  const tiltAngle =
    effectiveLine?.tiltAngle ??
    (bilingualAnimation === 'slanted_block_stack'
      ? -2
      : bilingualAnimation === 'alternating_kinetic_stack'
        ? -1.5
        : 0);
  const sinhalaGuard = primaryLine?.sinhalaGuard ?? true;
  const strikethroughEnabled = effectiveLine?.strikethroughEnabled ?? false;
  const calloutDirection = effectiveLine?.calloutDirection ?? 'bottom';
  const lowerThirdBanner = effectiveLine?.lowerThirdBanner ?? false;
  const lineHasSinhala = Boolean(
    primaryLine?.words.some((w) => containsSinhala(w.text))
  );
  const wordSpacing = primaryLine?.wordSpacing ?? 0.35;
  const letterSpacing = effectiveLine?.letterSpacing ?? 0;
  const lineSpacing = primaryLine?.lineSpacing ?? 1.25;
  const depthEffect = primaryLine?.depthEffect ?? false;
  const depthThreshold = primaryLine?.depthThreshold ?? 0.45;
  const activeStyledPreset = effectiveLine
    ? resolveEffectivePreset(effectiveLine)
    : null;
  const activeTimingMode: TimingMode =
    effectiveLine?.timingMode ?? activeStyledPreset?.timingMode ?? 'word';

  const clampNum = (v: number, min: number, max: number) =>
    Math.max(min, Math.min(max, v));

  return (
    <div className="flex h-full flex-col border-l border-[#2a2a3e] bg-[#1a1a24]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#2a2a3e] px-4 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[#a0a0b8]">
          Style Inspector
        </h2>
        {primaryLine && totalLines > 1 && !isAllSelected && (
          <button
            onClick={applyPrimaryStyleToAll}
            title="Copy this line's style to all subtitle lines"
            className="flex items-center gap-1 rounded-md bg-[#24243a] px-2 py-1 text-[11px] font-medium text-[#c7c0ff] hover:bg-[#6c5ce7] hover:text-white"
          >
            {appliedAllFeedback ? (
              <>
                <Check size={12} /> Applied
              </>
            ) : (
              <>
                <Layers size={12} /> Copy to All
              </>
            )}
          </button>
        )}
      </div>

      {/* Scope toggle: Edit Single Line, Specific Word(s), or All Subtitles */}
      {totalLines > 0 && (
        <div
          className={`border-b px-3 py-2 transition-colors ${
            isWordScope
              ? 'border-[#ec4899]/50 bg-[#221222]'
              : 'border-[#2a2a3e] bg-[#14141e]'
          }`}
        >
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#0f0f14] p-1">
            <button
              type="button"
              onClick={() => {
                const target = primaryLine ?? project.lines[0];
                if (target) onSelectSingleLine(target.id);
              }}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                !isAllSelected && !isWordScope && selectedLines.length > 0
                  ? 'bg-[#6c5ce7] text-white'
                  : 'text-[#a0a0b8] hover:text-white'
              }`}
            >
              {isMultiSelected && !isAllSelected
                ? `Selected (${selectedLines.length})`
                : 'Single Line'}
            </button>
            <button
              type="button"
              onClick={onSelectAllLines}
              className={`flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                isAllSelected
                  ? 'bg-[#6c5ce7] text-white'
                  : 'text-[#a0a0b8] hover:text-white'
              }`}
            >
              <CheckSquare size={12} />
              All ({totalLines})
            </button>
          </div>

          {/* Interactive Word Selector Bar (select 1 or more words to route ALL inspector styles to them!) */}
          {primaryLine && !isMultiSelected && primaryLine.words.length > 0 && (
            <div className="mt-2 space-y-1.5">
              <div className="flex items-center justify-between text-[10px]">
                <span className="flex items-center gap-1 font-semibold uppercase tracking-wider text-[#f472b6]">
                  <Paintbrush size={10} />
                  Target Word
                </span>
                <div className="flex items-center gap-2">
                  {isWordScope && (
                    <button
                      type="button"
                      onClick={resetSelectedWordsStyle}
                      title="Reset custom styles on selected word(s)"
                      className="flex items-center gap-0.5 text-[#fbcfe8] hover:text-white hover:underline"
                    >
                      <RotateCcw size={9} />
                      Reset
                    </button>
                  )}
                  {styledWordCountInLine > 0 && !isWordScope && (
                    <button
                      type="button"
                      onClick={clearPrimaryLineWordStyles}
                      className="text-[#f472b6] hover:underline"
                    >
                      Clear {styledWordCountInLine}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={onClearWordSelection}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                    !isWordScope
                      ? 'bg-[#6c5ce7] text-white'
                      : 'bg-[#0f0f14] text-[#a0a0b8] hover:text-white'
                  }`}
                >
                  Whole Line
                </button>
                {primaryLine.words.map((word) => {
                  const picked = selectedWordIds.includes(word.id);
                  const custom = hasCustomWordStyle(word);
                  const dot = word.style?.bgColor ?? word.style?.textColor;
                  return (
                    <button
                      key={word.id}
                      type="button"
                      onClick={(e) =>
                        onSelectWordInLine(
                          primaryLine.id,
                          word.id,
                          e.shiftKey || e.metaKey || e.ctrlKey
                        )
                      }
                      title="Click to edit ALL styles, presets & templates for this word only (Shift+click for multiple)"
                      style={{
                        fontFamily: word.style?.fontFamily ?? primaryLine.fontFamily,
                      }}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] transition-all ${
                        picked
                          ? 'border-[#f472b6] bg-[#ec4899]/30 text-white ring-1 ring-[#f472b6]'
                          : custom
                            ? 'border-[#6c5ce7]/70 bg-[#221d38] text-white hover:border-[#f472b6]'
                            : 'border-[#2a2a3e] bg-[#0f0f14] text-[#c0c0d8] hover:border-[#f472b6]/70 hover:text-white'
                      }`}
                    >
                      {custom && (
                        <span
                          className="h-1.5 w-1.5 flex-shrink-0 rounded-full"
                          style={{ backgroundColor: dot ?? '#f472b6' }}
                        />
                      )}
                      <span>{word.text}</span>
                    </button>
                  );
                })}
              </div>

              {isWordScope && (
                <div className="rounded-md border border-[#ec4899]/40 bg-[#ec4899]/10 px-2 py-1 text-[10px] leading-snug text-[#fbcfe8]">
                  <strong>
                    Word Mode (
                    {activeSelectedWords.length === 1
                      ? `"${activeSelectedWords[0].text}"`
                      : `${activeSelectedWords.length} words`}
                    ):
                  </strong>{' '}
                  Bilingual Styles, Caption Styles, Studio Templates, Font, Size &amp; Colors below apply{' '}
                  <strong>only to selected word(s)</strong>.
                </div>
              )}
            </div>
          )}

          {isMultiSelected && (
            <p className="mt-1.5 text-center text-[11px] text-[#b5acff]">
              {isAllSelected
                ? `Changes apply to all ${totalLines} subtitles live`
                : `Changes apply to ${selectedLines.length} selected subtitles live`}
            </p>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {/* Bottom Color Fade Background Layer (Video-wide scrim behind captions) */}
        <div className="mb-4 space-y-2.5 rounded-lg border border-[#2a2a3e] bg-[#141422] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Contrast size={13} className="text-[#8b7ef8]" />
              <span className="text-xs font-semibold text-white">
                Bottom Color Fade
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={bottomFade.enabled}
              onClick={() =>
                updateBottomFade({ enabled: !bottomFade.enabled })
              }
              className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full transition-colors ${
                bottomFade.enabled ? 'bg-[#6c5ce7]' : 'bg-[#2a2a3e]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                  bottomFade.enabled ? 'translate-x-4' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
          <p className="text-[10px] leading-relaxed text-[#9a9ab5]">
            Soft gradient mist or shadow rising from the bottom of the video behind captions for crisp readability.
          </p>

          {bottomFade.enabled && (
            <div className="space-y-2.5 border-t border-[#2a2a3e] pt-2">
              {/* Show / Hide Bottom Fade Trim Panel Switch */}
              <div className="flex items-center justify-between gap-2 rounded-md bg-[#0f0f14] px-2 py-1.5">
                <div className="flex flex-col">
                  <span className="text-[11px] font-medium text-white">
                    Show Fade Trim Panel
                  </span>
                  <span className="text-[9px] text-[#7c7c9a]">
                    Timeline bar under video preview (T)
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showFadeTrimPanel}
                  onClick={onToggleFadeTrimPanel}
                  className={`relative inline-flex h-4 w-8 flex-shrink-0 items-center rounded-full transition-colors ${
                    showFadeTrimPanel ? 'bg-[#6c5ce7]' : 'bg-[#2a2a3e]'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                      showFadeTrimPanel ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* Quick Fade Color Swatches + Custom Picker */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#a0a0b8]">
                  <span>Fade Color</span>
                  <span className="font-mono text-[10px] uppercase text-white">
                    {bottomFade.color}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {BOTTOM_FADE_SWATCHES.map((swatch) => {
                    const isSelected =
                      bottomFade.color.toLowerCase() ===
                      swatch.color.toLowerCase();
                    return (
                      <button
                        key={swatch.color}
                        type="button"
                        title={swatch.label}
                        onClick={() =>
                          updateBottomFade({ color: swatch.color })
                        }
                        className={`h-6 w-6 rounded-md border transition-all ${
                          isSelected
                            ? 'scale-105 border-[#8b7ef8] ring-2 ring-[#6c5ce7]'
                            : 'border-[#3a3a54] hover:border-white/70'
                        }`}
                        style={{ backgroundColor: swatch.color }}
                      />
                    );
                  })}
                  <label
                    title="Pick any custom fade color"
                    className="ml-auto flex cursor-pointer items-center gap-1 rounded-md border border-[#2a2a3e] bg-[#0f0f14] px-1.5 py-0.5 text-[10px] text-[#a0a0b8] hover:border-[#6c5ce7] hover:text-white"
                  >
                    <input
                      type="color"
                      value={bottomFade.color}
                      onChange={(e) =>
                        updateBottomFade({ color: e.target.value })
                      }
                      className="h-4 w-4 cursor-pointer rounded bg-transparent"
                    />
                    <span>Custom</span>
                  </label>
                </div>
              </div>

              {/* Fade Height */}
              <div>
                <div className="mb-1 flex justify-between text-[11px] text-[#a0a0b8]">
                  <span>Fade Height</span>
                  <span className="text-white">
                    {bottomFade.heightPercent}%
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={80}
                  step={2}
                  value={bottomFade.heightPercent}
                  onChange={(e) =>
                    updateBottomFade({
                      heightPercent: parseInt(e.target.value, 10),
                    })
                  }
                  className="w-full accent-[#6c5ce7]"
                />
              </div>

              {/* Fade Strength / Opacity */}
              <div>
                <div className="mb-1 flex justify-between text-[11px] text-[#a0a0b8]">
                  <span>Fade Strength</span>
                  <span className="text-white">
                    {Math.round(bottomFade.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={100}
                  step={5}
                  value={Math.round(bottomFade.opacity * 100)}
                  onChange={(e) =>
                    updateBottomFade({
                      opacity: parseInt(e.target.value, 10) / 100,
                    })
                  }
                  className="w-full accent-[#6c5ce7]"
                />
              </div>

              {/* Smooth Edge Transition (fade-in/out between trimmed parts) */}
              <div>
                <div className="mb-1 flex justify-between text-[11px] text-[#a0a0b8]">
                  <span>Edge Fade In/Out</span>
                  <span className="font-mono text-white">
                    {(bottomFade.transitionSec ?? 0.25).toFixed(2)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round((bottomFade.transitionSec ?? 0.25) * 100)}
                  onChange={(e) =>
                    updateBottomFade({
                      transitionSec: parseInt(e.target.value, 10) / 100,
                    })
                  }
                  className="w-full accent-[#6c5ce7]"
                />
              </div>

              {/* Trimmed Video Parts Summary & Numeric Fine-Tuning */}
              <div className="space-y-1.5 rounded-md border border-[#2a2a3e]/80 bg-[#0f0f14] p-2">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold uppercase tracking-wider text-[#a0a0b8]">
                    Active Video Parts
                  </span>
                  {bottomFade.ranges && bottomFade.ranges.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => updateBottomFade({ ranges: undefined })}
                      className="text-[#8b7ef8] hover:underline"
                    >
                      Reset Full Video
                    </button>
                  ) : (
                    <span className="text-emerald-300">Full Video</span>
                  )}
                </div>

                {bottomFade.ranges && bottomFade.ranges.length > 0 ? (
                  <div className="space-y-1">
                    {bottomFade.ranges.map((r, idx) => (
                      <div
                        key={r.id}
                        className="flex items-center gap-1 text-[10px] text-[#a0a0b8]"
                      >
                        <span className="w-5 font-mono text-[#8e8ea8]">
                          #{idx + 1}
                        </span>
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          max={project.durationSec}
                          value={r.startSec}
                          onChange={(e) => {
                            const val = Math.max(
                              0,
                              parseFloat(e.target.value) || 0
                            );
                            const next = (bottomFade.ranges ?? []).map((it) =>
                              it.id === r.id
                                ? {
                                    ...it,
                                    startSec: Math.min(val, Math.max(0, it.endSec - 0.2)),
                                  }
                                : it
                            );
                            updateBottomFade({ ranges: next });
                          }}
                          className="w-14 rounded border border-[#2a2a3e] bg-[#141422] px-1 py-0.5 font-mono text-[10px] text-white"
                        />
                        <span>→</span>
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          max={project.durationSec}
                          value={r.endSec}
                          onChange={(e) => {
                            const val = Math.min(
                              project.durationSec,
                              parseFloat(e.target.value) || 0
                            );
                            const next = (bottomFade.ranges ?? []).map((it) =>
                              it.id === r.id
                                ? {
                                    ...it,
                                    endSec: Math.max(val, it.startSec + 0.2),
                                  }
                                : it
                            );
                            updateBottomFade({ ranges: next });
                          }}
                          className="w-14 rounded border border-[#2a2a3e] bg-[#141422] px-1 py-0.5 font-mono text-[10px] text-white"
                        />
                        <span className="text-[9px] text-[#6d6d8a]">s</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] leading-relaxed text-[#7c7c9a]">
                    Drag the handles on the <strong className="text-[#c7c0ff]">Bottom Fade Trim</strong> bar under the video preview, or click <strong className="text-[#c7c0ff]">+ Add Part</strong> to apply only to selected parts.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {primaryLine ? (
          <div className="space-y-5">
            {/* Word Popup Direction: Horizontal vs Vertical */}
            <div className="space-y-2 rounded-lg border border-[#6c5ce7]/40 bg-[#141422] p-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  {wordLayout === 'vertical' ? (
                    <Rows3 size={13} className="text-[#8b7ef8]" />
                  ) : (
                    <Columns3 size={13} className="text-[#8b7ef8]" />
                  )}
                  Word Popup Flow
                </span>
                <span className="rounded bg-[#6c5ce7]/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-[#c7c0ff]">
                  {wordLayout}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 rounded-md bg-[#0f0f14] p-1">
                <button
                  type="button"
                  onClick={() =>
                    updateSelectedLines({ wordLayout: 'horizontal' })
                  }
                  className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-[11px] font-medium transition-colors ${
                    wordLayout === 'horizontal'
                      ? 'bg-[#6c5ce7] text-white'
                      : 'text-[#a0a0b8] hover:text-white'
                  }`}
                >
                  <Columns3 size={12} />
                  Horizontal
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateSelectedLines({ wordLayout: 'vertical' })
                  }
                  className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-[11px] font-medium transition-colors ${
                    wordLayout === 'vertical'
                      ? 'bg-[#6c5ce7] text-white'
                      : 'text-[#a0a0b8] hover:text-white'
                  }`}
                >
                  <Rows3 size={12} />
                  Vertical Stack
                </button>
              </div>
              <p className="text-[10px] leading-relaxed text-[#9a9ab5]">
                Choose whether words in a single caption line pop in side-by-side horizontally or stacked vertically.
              </p>
            </div>

            {/* Extra per-word quick toggles (Weight, Italic, Tilt, Pill Shape) when editing specific word(s) */}
            {isWordScope && primarySelectedWord && (
              <div className="space-y-2 rounded-lg border border-[#ec4899]/40 bg-[#1a1220] p-2.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#fbcfe8]">
                  <span>Word Extra Styling</span>
                  <button
                    type="button"
                    onClick={resetSelectedWordsStyle}
                    className="text-[10px] font-normal text-[#f472b6] hover:underline"
                  >
                    Reset Word
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  {([400, 700, 900] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() =>
                        updatePrimaryWordsStyle(selectedWordIds, (prev) => ({
                          ...(prev ?? {}),
                          fontWeight: w,
                        }))
                      }
                      className={`flex-1 rounded py-1 text-[10px] font-medium ${
                        primarySelectedWord.style?.fontWeight === w
                          ? 'bg-[#ec4899] text-white'
                          : 'bg-[#0f0f14] text-[#a0a0b8] hover:text-white'
                      }`}
                    >
                      {w === 400 ? 'Reg' : w === 700 ? 'Bold' : 'Black'}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      updatePrimaryWordsStyle(selectedWordIds, (prev) => ({
                        ...(prev ?? {}),
                        italic: !prev?.italic,
                      }))
                    }
                    className={`rounded px-2 py-1 text-[10px] italic ${
                      primarySelectedWord.style?.italic
                        ? 'bg-[#ec4899] text-white'
                        : 'bg-[#0f0f14] text-[#a0a0b8] hover:text-white'
                    }`}
                  >
                    Italic
                  </button>
                </div>
                <div>
                  <div className="mb-0.5 flex justify-between text-[10px] text-[#d6b4c8]">
                    <span>Word Tilt</span>
                    <span className="font-mono text-white">
                      {tiltAngle > 0 ? `+${tiltAngle}` : tiltAngle}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-10}
                    max={10}
                    step={0.5}
                    value={tiltAngle}
                    onChange={(e) =>
                      updateSelectedLines({
                        tiltAngle: parseFloat(e.target.value),
                      })
                    }
                    className="w-full accent-[#ec4899]"
                  />
                </div>
              </div>
            )}

            {/* Bilingual (Sinhala + English) 6-Style Animation System */}
            <div className="space-y-3 rounded-lg border border-[#ff4d00]/40 bg-[#14141e] p-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#ffd8c7]">
                  <SlidersHorizontal size={12} className="text-[#ff6b2b]" />
                  Bilingual Kinetic Styles (6)
                </label>
                {bilingualAnimation && (
                  <button
                    type="button"
                    onClick={() =>
                      updateSelectedLines({ bilingualAnimation: undefined })
                    }
                    className="text-[10px] text-[#a0a0b8] hover:text-white hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>

              {/* Preset Selector Dropdown (only the 6 active spec styles) */}
              <select
                value={bilingualAnimation ?? ''}
                onChange={(e) => {
                  const val = e.target.value as AnimationStyleId | '';
                  if (!val) {
                    updateSelectedLines({ bilingualAnimation: undefined });
                  } else {
                    applyBilingualAnimationStyle(val);
                  }
                }}
                className="w-full rounded-md border border-[#2a2a3e] bg-[#0f0f14] px-2.5 py-1.5 text-xs text-white focus:border-[#ff4d00] focus:outline-none"
              >
                <option value="">— Select Bilingual Animation Style —</option>
                {BILINGUAL_ANIMATION_STYLES.map((style) => (
                  <option key={style.id} value={style.id}>
                    [{style.badge}] {style.label}
                  </option>
                ))}
              </select>

              {/* Quick 6-Style Cards */}
              <div className="grid grid-cols-2 gap-1.5">
                {BILINGUAL_ANIMATION_STYLES.map((style) => {
                  const isActiveStyle = bilingualAnimation === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => applyBilingualAnimationStyle(style.id)}
                      title={style.description}
                      className={`flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 text-left text-[11px] font-medium transition-colors ${
                        isActiveStyle
                          ? 'border-[#ff4d00] bg-[#ff4d00]/20 text-white ring-1 ring-[#ff4d00]/70'
                          : 'border-[#2a2a3e] bg-[#0f0f14] text-[#c0c0d8] hover:border-[#ff4d00]/60 hover:bg-[#1e1e2e] hover:text-white'
                      }`}
                    >
                      <span className="truncate">{style.shortLabel}</span>
                      <span
                        className={`flex-shrink-0 rounded px-1 py-0.5 text-[8px] font-bold uppercase ${
                          style.badge === 'V2'
                            ? 'bg-[#ff4d00]/25 text-[#ffb494]'
                            : 'bg-[#6c5ce7]/25 text-[#c7c0ff]'
                        }`}
                      >
                        {style.badge}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Active Bilingual Style Fine Controls */}
              {bilingualAnimation && (
                <div className="space-y-2.5 border-t border-[#2a2a3e] pt-2.5">
                  {/* Word vs Line Timing */}
                  <div className="grid grid-cols-2 gap-1 rounded-md bg-[#0f0f14] p-0.5">
                    {(['word', 'line'] as TimingMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => updateSelectedLines({ timingMode: mode })}
                        className={`rounded py-1 text-[10px] font-medium transition-colors ${
                          activeTimingMode === mode
                            ? 'bg-[#ff4d00] text-white'
                            : 'text-[#a0a0b8] hover:text-white'
                        }`}
                      >
                        {mode === 'word' ? 'Word Pop Timing' : 'Line Stagger'}
                      </button>
                    ))}
                  </div>

                  {/* Block Theme Switcher */}
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px] text-[#a0a0b8]">
                      <span>Block / Pill Palette</span>
                      <span className="text-[10px] text-white">
                        {BLOCK_THEMES.find((t) => t.id === blockTheme)?.label}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {BLOCK_THEMES.map((theme) => {
                        const selected = blockTheme === theme.id;
                        return (
                          <button
                            key={theme.id}
                            type="button"
                            onClick={() =>
                              updateSelectedLines({ blockTheme: theme.id })
                            }
                            title={`${theme.label} (${theme.group})`}
                            className={`flex h-7 items-center justify-center rounded-md border p-0.5 transition-all ${
                              selected
                                ? 'border-white ring-1 ring-[#ff4d00]'
                                : 'border-[#2a2a3e] hover:border-[#8b7ef8]'
                            }`}
                          >
                            <span
                              className="h-full w-1/2 rounded-l-sm"
                              style={{ backgroundColor: theme.primaryBg }}
                            />
                            <span
                              className="h-full w-1/2 rounded-r-sm"
                              style={{ backgroundColor: theme.secondaryBg }}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Tilt Angle Slider (-4deg to +4deg) for slanted / kinetic stacks */}
                  {(bilingualAnimation === 'slanted_block_stack' ||
                    bilingualAnimation === 'alternating_kinetic_stack') && (
                    <div>
                      <div className="mb-1 flex justify-between text-[11px] text-[#a0a0b8]">
                        <span>Tilt Angle</span>
                        <span className="font-mono text-white">
                          {tiltAngle > 0 ? `+${tiltAngle}` : tiltAngle}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-4}
                        max={4}
                        step={0.5}
                        value={tiltAngle}
                        onChange={(e) =>
                          updateSelectedLines({
                            tiltAngle: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-[#ff4d00]"
                      />
                    </div>
                  )}

                  {/* Lower-Third Banner Variant toggle for alternating_kinetic_stack */}
                  {bilingualAnimation === 'alternating_kinetic_stack' && (
                    <label className="flex cursor-pointer items-center justify-between rounded-md bg-[#0f0f14] px-2 py-1.5 text-[11px] text-[#d0d0e4]">
                      <span>Lower-Third Accent Banner</span>
                      <input
                        type="checkbox"
                        checked={lowerThirdBanner}
                        onChange={(e) =>
                          updateSelectedLines({
                            lowerThirdBanner: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 accent-[#ff4d00]"
                      />
                    </label>
                  )}

                  {/* Callout Pointer Direction for speech_bubble */}
                  {bilingualAnimation === 'speech_bubble' && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#a0a0b8]">
                      <span>Bubble Pointer</span>
                      <div className="grid grid-cols-2 gap-1 rounded bg-[#0f0f14] p-0.5">
                        {(['top', 'bottom'] as const).map((dir) => (
                          <button
                            key={dir}
                            type="button"
                            onClick={() =>
                              updateSelectedLines({ calloutDirection: dir })
                            }
                            className={`rounded px-2 py-0.5 text-[10px] capitalize ${
                              calloutDirection === dir
                                ? 'bg-[#ff4d00] text-white'
                                : 'text-[#a0a0b8] hover:text-white'
                            }`}
                          >
                            {dir}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Strikethrough Cancel Toggle + Word Picker */}
                  {bilingualAnimation === 'strikethrough_cancel' && (
                    <div className="space-y-1.5 rounded-md bg-[#0f0f14] p-2">
                      <label className="flex cursor-pointer items-center justify-between text-[11px] text-[#d0d0e4]">
                        <span className="flex items-center gap-1">
                          <Strikethrough size={12} className="text-[#e51e2b]" />
                          Strike All Words in Line
                        </span>
                        <input
                          type="checkbox"
                          checked={strikethroughEnabled}
                          onChange={(e) =>
                            updateSelectedLines({
                              strikethroughEnabled: e.target.checked,
                            })
                          }
                          className="h-3.5 w-3.5 accent-[#e51e2b]"
                        />
                      </label>
                      {primaryLine.words.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {primaryLine.words.map((w) => (
                            <button
                              key={w.id}
                              type="button"
                              onClick={() =>
                                togglePrimaryWordStrikethrough(w.id)
                              }
                              style={{ fontFamily: primaryLine.fontFamily }}
                              className={`rounded px-1.5 py-0.5 text-[10px] transition-colors ${
                                w.strikethrough
                                  ? 'bg-[#e51e2b]/25 text-red-200 line-through ring-1 ring-[#e51e2b]'
                                  : 'bg-[#1b1b29] text-[#a0a0b8] hover:text-white'
                              }`}
                            >
                              {w.text}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Language / Sinhala Unicode Guard Toggle */}
              <div className="flex items-center justify-between gap-2 border-t border-[#2a2a3e] pt-2">
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#d0d0e4]">
                  <ShieldCheck
                    size={13}
                    className={
                      sinhalaGuard ? 'text-emerald-400' : 'text-[#5c5c7a]'
                    }
                  />
                  <span>Sinhala Font Guard</span>
                </label>
                <div className="flex items-center gap-2">
                  {lineHasSinhala && (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300">
                      සිංහල Detected
                    </span>
                  )}
                  <input
                    type="checkbox"
                    checked={sinhalaGuard}
                    onChange={(e) =>
                      updateSelectedLines({ sinhalaGuard: e.target.checked })
                    }
                    title="Auto-detect Sinhala Unicode (U+0D80-0DFF) to enforce zero letter-spacing, no uppercase, and generous pilla padding"
                    className="h-3.5 w-3.5 accent-emerald-500"
                  />
                </div>
              </div>
            </div>

            {/* Capify-inspired Sinhala-Safe Style Presets Gallery (32 presets + Saved Looks) */}
            <CaptionStyleGallery
              activePresetId={effectiveLine?.stylePresetId}
              savedLooks={savedLooks}
              onSelectPreset={applyCaptionStylePreset}
              onSaveCurrentLook={handleSaveCurrentLook}
              onDeleteSavedLook={handleDeleteSavedLook}
            />

            {/* Timing Mode Toggle (Word vs Line) when a Styled Preset is active */}
            {activeStyledPreset && (
              <div className="rounded-lg border border-[#2a2a3e] bg-[#14141e] p-2">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#a0a0b8]">
                  <span className="font-medium">
                    {activeStyledPreset.name}
                  </span>
                  <span className="rounded bg-[#6c5ce7]/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-[#c7c0ff]">
                    {activeStyledPreset.family}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1 rounded-md bg-[#0f0f14] p-0.5">
                  {(['word', 'line'] as TimingMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => updateSelectedLines({ timingMode: mode })}
                      className={`rounded py-1 text-[11px] font-medium capitalize transition-colors ${
                        activeTimingMode === mode
                          ? 'bg-[#6c5ce7] text-white'
                          : 'text-[#a0a0b8] hover:text-white'
                      }`}
                    >
                      {mode === 'word' ? 'Word Timing' : 'Line Timing'}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 1-Click Legacy Quick Templates */}
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#a0a0b8]">
                <Wand2 size={12} /> Studio Templates
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {STYLE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    onClick={() => applyTemplateToSelected(tpl.style)}
                    className="flex items-center gap-2 rounded-md border border-[#2a2a3e] bg-[#0f0f14] px-2 py-1.5 text-left transition-colors hover:border-[#6c5ce7] hover:bg-[#24243a]"
                  >
                    <span
                      className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-[11px] font-bold"
                      style={{
                        backgroundColor: tpl.previewBadgeColor,
                        color: tpl.previewTextColor,
                        fontFamily: tpl.style.fontFamily,
                      }}
                    >
                      සි
                    </span>
                    <span className="truncate text-[11px] font-medium text-white">
                      {tpl.name}
                    </span>
                    {tpl.badgeText && (
                      <span className="ml-auto flex-shrink-0 rounded bg-[#6c5ce7]/25 px-1 py-0.5 text-[8px] font-bold uppercase tracking-wide text-[#c7c0ff]">
                        {tpl.badgeText}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Depth Caption Effect (Behind Subject / Person) */}
            <div className="space-y-2.5 rounded-lg border border-[#6c5ce7]/35 bg-[#141422] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <UserCheck size={13} className="text-[#8b7ef8]" />
                  <span className="text-xs font-semibold text-white">
                    Depth Caption
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={depthEffect}
                  onClick={() =>
                    updateSelectedLines({
                      depthEffect: !depthEffect,
                      depthThreshold,
                    })
                  }
                  className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full transition-colors ${
                    depthEffect ? 'bg-[#6c5ce7]' : 'bg-[#2a2a3e]'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      depthEffect ? 'translate-x-4' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              <p className="text-[10px] leading-relaxed text-[#a0a0b8]">
                AI segments the person so captions tuck seamlessly behind their head &amp; body.
              </p>

              {depthEffect && (
                <div className="space-y-2 pt-1">
                  {!project.videoUrl ? (
                    <div className="rounded bg-amber-500/10 px-2 py-1.5 text-[10px] text-amber-200">
                      Upload a video with a person to preview Depth Caption.
                    </div>
                  ) : depthModelStatus === 'loading' ? (
                    <div className="flex items-center gap-1.5 rounded bg-[#6c5ce7]/15 px-2 py-1.5 text-[10px] text-[#c7c0ff]">
                      <Loader2 size={11} className="animate-spin" />
                      <span>Loading AI Depth mask…</span>
                    </div>
                  ) : depthModelStatus === 'error' ? (
                    <div className="rounded bg-red-500/10 px-2 py-1.5 text-[10px] text-red-200">
                      {depthModelError || 'Depth model failed to load.'}
                    </div>
                  ) : (
                    <div className="rounded bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-300">
                      AI Subject Mask Active
                    </div>
                  )}

                  {/* Edge Cutoff / Sensitivity */}
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-[#a0a0b8]">
                      <span>Mask Tightness</span>
                      <span className="text-white">
                        {Math.round(depthThreshold * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={80}
                      step={5}
                      value={Math.round(depthThreshold * 100)}
                      onChange={(e) =>
                        updateSelectedLines({
                          depthThreshold: parseInt(e.target.value, 10) / 100,
                        })
                      }
                      className="w-full accent-[#6c5ce7]"
                    />
                  </div>

                  {/* Quick Behind-Head Placement */}
                  <button
                    type="button"
                    onClick={() =>
                      updateSelectedLines({
                        yOffsetPercent: 72,
                        fontSize: Math.max(primaryLine.fontSize, 110),
                      })
                    }
                    className="w-full rounded-md bg-[#24243a] px-2 py-1 text-[11px] font-medium text-[#d6d1ff] hover:bg-[#6c5ce7] hover:text-white"
                  >
                    Place Behind Head (Top)
                  </button>
                </div>
              )}
            </div>

            {/* Sinhala Font Family (8 bundled local fonts) */}
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#a0a0b8]">
                <Type size={12} /> Sinhala Font ({SINHALA_FONTS.length})
              </label>
              <select
                value={effectiveLine?.fontFamily ?? primaryLine.fontFamily}
                onChange={(e) =>
                  updateSelectedLines({
                    fontFamily: e.target.value as SinhalaFontFamily,
                  })
                }
                className="w-full rounded-md border border-[#2a2a3e] bg-[#0f0f14] px-2.5 py-1.5 text-sm text-white"
              >
                {SINHALA_FONTS.map((f) => (
                  <option key={f.family} value={f.family}>
                    {f.label} — {f.tag}
                  </option>
                ))}
              </select>
              {/* Live font preview swatch */}
              <div
                className="mt-1.5 rounded-md border border-[#2a2a3e] bg-[#0f0f14] px-2.5 py-1.5 text-center text-sm text-white"
                style={{ fontFamily: effectiveLine?.fontFamily ?? primaryLine.fontFamily }}
              >
                සිංහල උපසිරැසි පෙරදසුන
              </div>
            </div>

            {/* Font Size */}
            <div>
              <label className="mb-1 flex justify-between text-xs font-medium text-[#a0a0b8]">
                <span>Font Size</span>
                <span className="text-white">
                  {effectiveLine?.fontSize ?? primaryLine.fontSize}px
                </span>
              </label>
              <input
                type="range"
                min={24}
                max={180}
                value={effectiveLine?.fontSize ?? primaryLine.fontSize}
                onChange={(e) =>
                  updateSelectedLines({
                    fontSize: parseInt(e.target.value, 10),
                  })
                }
                className="w-full accent-[#6c5ce7]"
              />
            </div>

            {/* Spacing Controls: Word, Letter & Line Spacing */}
            <div className="space-y-3 rounded-lg border border-[#2a2a3e] bg-[#14141e] p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a0a0b8]">
                  Spacing
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateSelectedLines({
                      wordSpacing: 0.35,
                      letterSpacing: 0,
                      lineSpacing: 1.25,
                    })
                  }
                  className="text-[10px] text-[#8b7ef8] hover:underline"
                >
                  Reset
                </button>
              </div>

              {/* Word Spacing */}
              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-[#a0a0b8]">
                  <span>Word Space</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Decrease word spacing"
                      onClick={() =>
                        updateSelectedLines({
                          wordSpacing: Number(
                            clampNum(wordSpacing - 0.05, 0.1, 1.2).toFixed(2)
                          ),
                        })
                      }
                      className="rounded bg-[#24243a] p-0.5 text-white hover:bg-[#6c5ce7]"
                    >
                      <Minus size={12} />
                    </button>
                    <span className="w-10 text-center text-[11px] font-medium text-white">
                      {Math.round(wordSpacing * 100)}%
                    </span>
                    <button
                      type="button"
                      title="Increase word spacing"
                      onClick={() =>
                        updateSelectedLines({
                          wordSpacing: Number(
                            clampNum(wordSpacing + 0.05, 0.1, 1.2).toFixed(2)
                          ),
                        })
                      }
                      className="rounded bg-[#24243a] p-0.5 text-white hover:bg-[#6c5ce7]"
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={10}
                  max={120}
                  step={5}
                  value={Math.round(wordSpacing * 100)}
                  onChange={(e) =>
                    updateSelectedLines({
                      wordSpacing: parseInt(e.target.value, 10) / 100,
                    })
                  }
                  className="w-full accent-[#6c5ce7]"
                />
              </div>

              {/* Letter Spacing */}
              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-[#a0a0b8]">
                  <span>Letter Space</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Decrease letter spacing"
                      onClick={() =>
                        updateSelectedLines({
                          letterSpacing: clampNum(letterSpacing - 1, -2, 12),
                        })
                      }
                      className="rounded bg-[#24243a] p-0.5 text-white hover:bg-[#6c5ce7]"
                    >
                      <Minus size={12} />
                    </button>
                    <span className="w-10 text-center text-[11px] font-medium text-white">
                      {letterSpacing}px
                    </span>
                    <button
                      type="button"
                      title="Increase letter spacing"
                      onClick={() =>
                        updateSelectedLines({
                          letterSpacing: clampNum(letterSpacing + 1, -2, 12),
                        })
                      }
                      className="rounded bg-[#24243a] p-0.5 text-white hover:bg-[#6c5ce7]"
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={-2}
                  max={12}
                  step={1}
                  value={letterSpacing}
                  onChange={(e) =>
                    updateSelectedLines({
                      letterSpacing: parseInt(e.target.value, 10),
                    })
                  }
                  className="w-full accent-[#6c5ce7]"
                />
              </div>

              {/* Line Spacing */}
              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-[#a0a0b8]">
                  <span>Line Space</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Decrease line spacing"
                      onClick={() =>
                        updateSelectedLines({
                          lineSpacing: Number(
                            clampNum(lineSpacing - 0.1, 0.9, 2.2).toFixed(2)
                          ),
                        })
                      }
                      className="rounded bg-[#24243a] p-0.5 text-white hover:bg-[#6c5ce7]"
                    >
                      <Minus size={12} />
                    </button>
                    <span className="w-10 text-center text-[11px] font-medium text-white">
                      {lineSpacing.toFixed(1)}x
                    </span>
                    <button
                      type="button"
                      title="Increase line spacing"
                      onClick={() =>
                        updateSelectedLines({
                          lineSpacing: Number(
                            clampNum(lineSpacing + 0.1, 0.9, 2.2).toFixed(2)
                          ),
                        })
                      }
                      className="rounded bg-[#24243a] p-0.5 text-white hover:bg-[#6c5ce7]"
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={90}
                  max={220}
                  step={5}
                  value={Math.round(lineSpacing * 100)}
                  onChange={(e) =>
                    updateSelectedLines({
                      lineSpacing: parseInt(e.target.value, 10) / 100,
                    })
                  }
                  className="w-full accent-[#6c5ce7]"
                />
              </div>
            </div>

            {/* Y Offset */}
            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#a0a0b8]">
                <span className="flex items-center gap-1.5">
                  <MoveVertical size={12} /> Y Position
                </span>
                <span className="text-white">
                  {primaryLine.yOffsetPercent}%
                </span>
              </label>
              <input
                type="range"
                min={4}
                max={86}
                value={primaryLine.yOffsetPercent}
                onChange={(e) =>
                  updateSelectedLines({
                    yOffsetPercent: parseInt(e.target.value, 10),
                  })
                }
                className="w-full accent-[#6c5ce7]"
              />
            </div>

            {/* Text Alignment */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#a0a0b8]">
                Alignment
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {ALIGN_OPTIONS.map(({ value, icon: Icon, label }) => (
                  <button
                    key={value}
                    onClick={() => updateSelectedLines({ textAlign: value })}
                    title={label}
                    className={`flex items-center justify-center rounded-md py-1.5 ${
                      textAlign === value
                        ? 'bg-[#6c5ce7] text-white'
                        : 'bg-[#24243a] text-[#a0a0b8] hover:text-white'
                    }`}
                  >
                    <Icon size={14} />
                  </button>
                ))}
              </div>
            </div>

            {/* Outline / Stroke & Shadow */}
            <div className="space-y-2.5">
              <div>
                <label className="mb-1 flex justify-between text-xs font-medium text-[#a0a0b8]">
                  <span>Outline Thickness</span>
                  <span className="text-white">{strokeWidth}px</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={8}
                  value={strokeWidth}
                  onChange={(e) =>
                    updateSelectedLines({
                      strokeWidth: parseInt(e.target.value, 10),
                    })
                  }
                  className="w-full accent-[#6c5ce7]"
                />
              </div>

              <label className="flex cursor-pointer items-center justify-between text-xs text-[#a0a0b8]">
                <span>Drop Shadow</span>
                <input
                  type="checkbox"
                  checked={shadowEnabled}
                  onChange={(e) =>
                    updateSelectedLines({ shadowEnabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#6c5ce7]"
                />
              </label>
            </div>

            {/* Caption Background Bar */}
            <div className="space-y-2">
              <label className="flex justify-between text-xs font-medium text-[#a0a0b8]">
                <span>Caption Box Opacity</span>
                <span className="text-white">
                  {Math.round(bgOpacity * 100)}%
                </span>
              </label>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(bgOpacity * 100)}
                onChange={(e) =>
                  updateSelectedLines({
                    backgroundOpacity: parseInt(e.target.value, 10) / 100,
                  })
                }
                className="w-full accent-[#6c5ce7]"
              />
            </div>

            {/* Colors */}
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#a0a0b8]">
                <Palette size={12} /> Colors
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex cursor-pointer items-center gap-2 rounded-md bg-[#0f0f14] px-2 py-1.5">
                  <input
                    type="color"
                    value={effectiveLine?.textColor ?? primaryLine.textColor}
                    onChange={(e) =>
                      updateSelectedLines({ textColor: e.target.value })
                    }
                    className="h-6 w-6 cursor-pointer rounded border border-[#2a2a3e] bg-transparent"
                  />
                  <span className="text-xs text-[#a0a0b8]">Text</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-md bg-[#0f0f14] px-2 py-1.5">
                  <input
                    type="color"
                    value={
                      effectiveLine?.highlightColor ?? primaryLine.highlightColor
                    }
                    onChange={(e) =>
                      updateSelectedLines({
                        highlightColor: e.target.value,
                      })
                    }
                    className="h-6 w-6 cursor-pointer rounded border border-[#2a2a3e] bg-transparent"
                  />
                  <span className="text-xs text-[#a0a0b8]">Highlight</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-md bg-[#0f0f14] px-2 py-1.5">
                  <input
                    type="color"
                    value={effectiveLine?.strokeColor ?? primaryLine.strokeColor}
                    onChange={(e) =>
                      updateSelectedLines({ strokeColor: e.target.value })
                    }
                    className="h-6 w-6 cursor-pointer rounded border border-[#2a2a3e] bg-transparent"
                  />
                  <span className="text-xs text-[#a0a0b8]">Outline</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-md bg-[#0f0f14] px-2 py-1.5">
                  <input
                    type="color"
                    value={bgColor}
                    onChange={(e) =>
                      updateSelectedLines({
                        backgroundColor: e.target.value,
                        backgroundOpacity: bgOpacity > 0 ? bgOpacity : 0.65,
                      })
                    }
                    className="h-6 w-6 cursor-pointer rounded border border-[#2a2a3e] bg-transparent"
                  />
                  <span className="text-xs text-[#a0a0b8]">Box BG</span>
                </label>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-12 space-y-3 text-center text-sm text-[#4a4a6a]">
            <p>
              Select a subtitle line
              <br />
              to edit its style
            </p>
            {totalLines > 0 && (
              <button
                type="button"
                onClick={onSelectAllLines}
                className="rounded-md bg-[#6c5ce7] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#7c6cf7]"
              >
                Select All ({totalLines})
              </button>
            )}
          </div>
        )}
      </div>

      {/* Actions footer */}
      <div className="space-y-1.5 border-t border-[#2a2a3e] px-3 py-3">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            onClick={handleFirebaseSave}
            className="flex items-center justify-center gap-1.5 rounded-md bg-[#24243a] px-2 py-1.5 text-xs text-[#a0a0b8] hover:text-white"
          >
            <Save size={12} /> Save
          </button>
          <button
            onClick={handleFirebaseLoad}
            className="flex items-center justify-center gap-1.5 rounded-md bg-[#24243a] px-2 py-1.5 text-xs text-[#a0a0b8] hover:text-white"
          >
            <FolderOpen size={12} /> Load
          </button>
          <button
            onClick={() => srtInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 rounded-md bg-[#24243a] px-2 py-1.5 text-xs text-[#a0a0b8] hover:text-white"
          >
            <FileUp size={12} /> SRT ↑
          </button>
          <button
            onClick={handleSrtExport}
            className="flex items-center justify-center gap-1.5 rounded-md bg-[#24243a] px-2 py-1.5 text-xs text-[#a0a0b8] hover:text-white"
          >
            <FileDown size={12} /> SRT ↓
          </button>
          <button
            onClick={() => jsonInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 rounded-md bg-[#24243a] px-2 py-1.5 text-xs text-[#a0a0b8] hover:text-white"
          >
            <FileUp size={12} /> JSON ↑
          </button>
          <button
            onClick={handleJsonDownload}
            className="flex items-center justify-center gap-1.5 rounded-md bg-[#24243a] px-2 py-1.5 text-xs text-[#a0a0b8] hover:text-white"
          >
            <FileDown size={12} /> JSON ↓
          </button>
        </div>
        <button
          onClick={onOpenExportModal}
          className="flex w-full items-center justify-center gap-2 rounded-md bg-[#6c5ce7] px-3 py-2 text-sm font-medium text-white hover:bg-[#7c6cf7]"
        >
          <Film size={15} />
          Export MP4 / Files
        </button>
        <input
          ref={srtInputRef}
          type="file"
          accept=".srt,text/plain"
          onChange={handleSrtImport}
          className="hidden"
        />
        <input
          ref={jsonInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleJsonImport}
          className="hidden"
        />
      </div>
    </div>
  );
};

export default StyleInspectorPane;
