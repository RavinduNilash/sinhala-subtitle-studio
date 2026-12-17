'use client';

import React, { useState, useCallback, useRef } from 'react';
import {
  Plus,
  Trash2,
  Sparkles,
  Languages,
  Clock,
  Loader2,
  CheckSquare,
  Square,
  SplitSquareHorizontal,
  Star,
  FileText,
  FileJson,
  Strikethrough,
  Minus,
  Paintbrush,
} from 'lucide-react';
import {
  BILINGUAL_ANIMATION_STYLES,
  type CaptionLine,
  type VideoProject,
} from '@/types/caption';
import { hasCustomWordStyle } from '@/lib/wordStyleUtils';
import { getCaptionPresetById } from '@/data/captionPresets';
import {
  singlishToSinhala,
  textToWordTokens,
} from '@/lib/singlishToSinhala';
import {
  CAPTION_SPLIT_LEVELS,
  type CaptionSplitLevel,
} from '@/lib/captionChunker';

interface SubtitleEditorPaneProps {
  project: VideoProject;
  selectedLineIds: string[];
  selectedWordIds: string[];
  uploadedFile: File | null;
  singlishEnabled: boolean;
  splitLevel: CaptionSplitLevel;
  isTranscribing: boolean;
  transcribeStatus: string | null;
  transcribeError: string | null;
  onSelectSingleLine: (id: string) => void;
  onToggleLineSelection: (id: string) => void;
  onSelectAllLines: () => void;
  onClearSelection: () => void;
  onSelectWordInLine: (lineId: string, wordId: string, multi?: boolean) => void;
  onClearWordSelection: () => void;
  onChangeSplitLevel: (level: CaptionSplitLevel) => void;
  onResizeLineWordCount: (lineId: string, targetWords: number) => void;
  onUpdateProject: (updater: (prev: VideoProject) => VideoProject) => void;
  onToggleSinglish: () => void;
  onTranscribeFile: (file: File) => void;
  onCancelTranscribe: () => void;
  onImportSrtFile: (file: File) => void;
  onImportJsonFile: (file: File) => void;
}

const SubtitleEditorPane: React.FC<SubtitleEditorPaneProps> = ({
  project,
  selectedLineIds,
  selectedWordIds,
  uploadedFile,
  singlishEnabled,
  splitLevel,
  isTranscribing,
  transcribeStatus,
  transcribeError,
  onSelectSingleLine,
  onToggleLineSelection,
  onSelectAllLines,
  onClearSelection,
  onSelectWordInLine,
  onClearWordSelection,
  onChangeSplitLevel,
  onResizeLineWordCount,
  onUpdateProject,
  onToggleSinglish,
  onTranscribeFile,
  onCancelTranscribe,
  onImportSrtFile,
  onImportJsonFile,
}) => {
  const [singlishInputs, setSinglishInputs] = useState<
    Record<string, string>
  >({});
  const srtFileInputRef = useRef<HTMLInputElement>(null);
  const jsonFileInputRef = useRef<HTMLInputElement>(null);

  const totalLines = project.lines.length;
  const selectedCount = selectedLineIds.length;
  const allSelected = totalLines > 0 && selectedCount === totalLines;
  const singleSelectedLine =
    selectedCount === 1
      ? (project.lines.find((l) => l.id === selectedLineIds[0]) ?? null)
      : null;
  const activeSplitDisplayCount = singleSelectedLine
    ? singleSelectedLine.words.length
    : splitLevel;

  const addLine = useCallback(() => {
    const lastLine = project.lines[project.lines.length - 1];
    const startSec = lastLine ? lastLine.endSec + 0.5 : 0;
    const endSec = startSec + 2.5;
    const lineId = `line-${Date.now()}`;

    const newLine: CaptionLine = {
      id: lineId,
      startSec,
      endSec,
      words: [
        {
          id: `${lineId}-w0`,
          text: 'නව',
          startSec,
          endSec: startSec + 1.25,
        },
        {
          id: `${lineId}-w1`,
          text: 'පේළිය',
          startSec: startSec + 1.25,
          endSec,
        },
      ],
      preset: lastLine?.preset ?? 'pop',
      stylePresetId: lastLine?.stylePresetId,
      stylePreset: lastLine?.stylePreset,
      bilingualAnimation: lastLine?.bilingualAnimation,
      wordLayout: lastLine?.wordLayout ?? 'horizontal',
      blockTheme: lastLine?.blockTheme,
      tiltAngle: lastLine?.tiltAngle,
      sinhalaGuard: lastLine?.sinhalaGuard ?? true,
      strikethroughEnabled: lastLine?.strikethroughEnabled,
      calloutDirection: lastLine?.calloutDirection,
      lowerThirdBanner: lastLine?.lowerThirdBanner,
      timingMode: lastLine?.timingMode,
      fontFamily: lastLine?.fontFamily ?? 'Noto Sans Sinhala',
      fontSize: lastLine?.fontSize ?? 60,
      yOffsetPercent: lastLine?.yOffsetPercent ?? 15,
      textColor: lastLine?.textColor ?? '#FFFFFF',
      highlightColor: lastLine?.highlightColor ?? '#FFD93D',
      strokeColor: lastLine?.strokeColor ?? '#000000',
      strokeWidth: lastLine?.strokeWidth ?? 2,
      backgroundColor: lastLine?.backgroundColor ?? '#000000',
      backgroundOpacity: lastLine?.backgroundOpacity ?? 0,
      shadowEnabled: lastLine?.shadowEnabled ?? true,
      textAlign: lastLine?.textAlign ?? 'center',
      wordSpacing: lastLine?.wordSpacing ?? 0.35,
      letterSpacing: lastLine?.letterSpacing ?? 0,
      lineSpacing: lastLine?.lineSpacing ?? 1.25,
      depthEffect: lastLine?.depthEffect ?? false,
      depthThreshold: lastLine?.depthThreshold ?? 0.45,
    };

    onUpdateProject((prev) => ({
      ...prev,
      lines: [...prev.lines, newLine],
    }));
    onSelectSingleLine(lineId);
  }, [project.lines, onUpdateProject, onSelectSingleLine]);

  const deleteLine = useCallback(
    (lineId: string) => {
      onUpdateProject((prev) => ({
        ...prev,
        lines: prev.lines.filter((l) => l.id !== lineId),
      }));
    },
    [onUpdateProject]
  );

  const updateLineTime = useCallback(
    (lineId: string, field: 'startSec' | 'endSec', value: number) => {
      onUpdateProject((prev) => ({
        ...prev,
        lines: prev.lines.map((l) => {
          if (l.id !== lineId) return l;
          const updated = { ...l, [field]: value };
          updated.words = textToWordTokens(
            l.id,
            l.words.map((w) => w.text).join(' '),
            updated.startSec,
            updated.endSec
          ).map((w, idx) => ({
            ...w,
            ...(l.words[idx]?.isKeyWord ? { isKeyWord: true } : {}),
            ...(l.words[idx]?.strikethrough ? { strikethrough: true } : {}),
            ...(l.words[idx]?.style ? { style: l.words[idx].style } : {}),
          }));
          return updated;
        }),
      }));
    },
    [onUpdateProject]
  );

  const updateLineText = useCallback(
    (lineId: string, newText: string) => {
      onUpdateProject((prev) => ({
        ...prev,
        lines: prev.lines.map((l) => {
          if (l.id !== lineId) return l;
          const prevStarredTexts = new Set(
            l.words.filter((w) => w.isKeyWord).map((w) => w.text)
          );
          const prevStruckTexts = new Set(
            l.words.filter((w) => w.strikethrough).map((w) => w.text)
          );
          const prevStyleByText = new Map(
            l.words
              .filter((w) => Boolean(w.style))
              .map((w) => [w.text, w.style!] as const)
          );
          const words = textToWordTokens(l.id, newText, l.startSec, l.endSec).map(
            (w) => ({
              ...w,
              ...(prevStarredTexts.has(w.text) ? { isKeyWord: true } : {}),
              ...(prevStruckTexts.has(w.text) ? { strikethrough: true } : {}),
              ...(prevStyleByText.has(w.text)
                ? { style: prevStyleByText.get(w.text) }
                : {}),
            })
          );
          return { ...l, words };
        }),
      }));
    },
    [onUpdateProject]
  );

  const shiftSelectedTimings = useCallback(
    (deltaSec: number) => {
      const targetIds =
        selectedLineIds.length > 0
          ? new Set(selectedLineIds)
          : new Set(project.lines.map((l) => l.id));

      onUpdateProject((prev) => ({
        ...prev,
        lines: prev.lines.map((l) => {
          if (!targetIds.has(l.id)) return l;
          const nextStart = Math.max(0, Number((l.startSec + deltaSec).toFixed(2)));
          const dur = Math.max(0.15, l.endSec - l.startSec);
          const nextEnd = Number((nextStart + dur).toFixed(2));
          const actualDelta = nextStart - l.startSec;
          return {
            ...l,
            startSec: nextStart,
            endSec: nextEnd,
            words: l.words.map((w) => ({
              ...w,
              startSec: Math.max(0, Number((w.startSec + actualDelta).toFixed(3))),
              endSec: Math.max(0.05, Number((w.endSec + actualDelta).toFixed(3))),
            })),
          };
        }),
      }));
    },
    [selectedLineIds, project.lines, onUpdateProject]
  );

  const toggleWordKeyStar = useCallback(
    (lineId: string, wordId: string) => {
      onUpdateProject((prev) => ({
        ...prev,
        lines: prev.lines.map((l) => {
          if (l.id !== lineId) return l;
          return {
            ...l,
            words: l.words.map((w) =>
              w.id === wordId ? { ...w, isKeyWord: !w.isKeyWord } : w
            ),
          };
        }),
      }));
    },
    [onUpdateProject]
  );

  const toggleWordStrikethrough = useCallback(
    (lineId: string, wordId: string) => {
      onUpdateProject((prev) => ({
        ...prev,
        lines: prev.lines.map((l) => {
          if (l.id !== lineId) return l;
          return {
            ...l,
            words: l.words.map((w) =>
              w.id === wordId ? { ...w, strikethrough: !w.strikethrough } : w
            ),
          };
        }),
      }));
    },
    [onUpdateProject]
  );

  const handleSinglishInput = useCallback(
    (lineId: string, raw: string) => {
      setSinglishInputs((prev) => ({ ...prev, [lineId]: raw }));
      const converted = singlishToSinhala(raw, true);
      updateLineText(lineId, converted);
    },
    [updateLineText]
  );

  const handleAutoTranscribeClick = useCallback(() => {
    if (uploadedFile) {
      onTranscribeFile(uploadedFile);
      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*,audio/*';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        onTranscribeFile(file);
      }
    };
    input.click();
  }, [uploadedFile, onTranscribeFile]);

  return (
    <div className="flex h-full flex-col border-r border-[#2a2a3e] bg-[#1a1a24]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#2a2a3e] px-4 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[#a0a0b8]">
          Subtitles
        </h2>
        <div className="flex gap-1.5">
          <button
            onClick={onToggleSinglish}
            title="Toggle Singlish live typing"
            className={`rounded-md p-1.5 text-xs ${
              singlishEnabled
                ? 'bg-[#6c5ce7] text-white'
                : 'text-[#a0a0b8] hover:bg-[#24243a]'
            }`}
          >
            <Languages size={16} />
          </button>
          <button
            onClick={addLine}
            title="Add subtitle line manually"
            className="rounded-md p-1.5 text-[#a0a0b8] hover:bg-[#24243a] hover:text-white"
          >
            <Plus size={16} />
          </button>
        </div>
      </div>

      {/* Caption Source Options: AI Generate · SRT Upload · JSON Upload */}
      <div className="border-b border-[#2a2a3e] bg-[#14141e] px-3 py-2.5">
        <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#a0a0b8]">
          <span>Add / Generate Captions</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={handleAutoTranscribeClick}
            disabled={isTranscribing}
            title={
              uploadedFile
                ? 'Generate Sinhala captions from uploaded video using Gemini AI'
                : 'Pick a video/audio file to generate Sinhala captions with AI'
            }
            className="flex flex-col items-center justify-center gap-1 rounded-md border border-[#6c5ce7]/40 bg-[#6c5ce7]/20 px-1.5 py-2 text-[11px] font-medium text-[#d6d1ff] transition-colors hover:bg-[#6c5ce7] hover:text-white disabled:opacity-50"
          >
            {isTranscribing ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Sparkles size={14} />
            )}
            <span>AI Generate</span>
          </button>
          <button
            type="button"
            onClick={() => srtFileInputRef.current?.click()}
            disabled={isTranscribing}
            title="Import captions from an .srt subtitle file"
            className="flex flex-col items-center justify-center gap-1 rounded-md border border-[#2a2a3e] bg-[#1e1e30] px-1.5 py-2 text-[11px] font-medium text-[#c0c0d8] transition-colors hover:border-[#6c5ce7] hover:bg-[#24243a] hover:text-white disabled:opacity-50"
          >
            <FileText size={14} className="text-[#8b7ef8]" />
            <span>SRT Upload</span>
          </button>
          <button
            type="button"
            onClick={() => jsonFileInputRef.current?.click()}
            disabled={isTranscribing}
            title="Import caption details from a .json file (Studio project, Whisper/Gemini, or caption array)"
            className="flex flex-col items-center justify-center gap-1 rounded-md border border-[#2a2a3e] bg-[#1e1e30] px-1.5 py-2 text-[11px] font-medium text-[#c0c0d8] transition-colors hover:border-[#00cec9] hover:bg-[#24243a] hover:text-white disabled:opacity-50"
          >
            <FileJson size={14} className="text-[#00cec9]" />
            <span>JSON Upload</span>
          </button>
        </div>
        <input
          ref={srtFileInputRef}
          type="file"
          accept=".srt,text/plain"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportSrtFile(f);
            e.target.value = '';
          }}
          className="hidden"
        />
        <input
          ref={jsonFileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportJsonFile(f);
            e.target.value = '';
          }}
          className="hidden"
        />
      </div>

      {/* Subtitle Separation Level (Words per line — applies to Selected Line(s) or All) */}
      <div className="border-b border-[#2a2a3e] bg-[#14141e] px-3 py-2">
        <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#a0a0b8]">
          <span className="flex items-center gap-1 font-medium">
            <SplitSquareHorizontal size={12} className="text-[#8b7ef8]" />
            Words / Line
          </span>
          <span className="rounded bg-[#24243a] px-1.5 py-0.5 text-[10px] font-medium text-[#c7c0ff]">
            {singleSelectedLine
              ? `This Line (${singleSelectedLine.words.length}w)`
              : selectedCount > 1 && !allSelected
                ? `${selectedCount} Selected`
                : `All Lines (${splitLevel}w)`}
          </span>
        </div>
        <div className="grid grid-cols-6 gap-1">
          {CAPTION_SPLIT_LEVELS.map((opt) => (
            <button
              key={opt.maxWords}
              type="button"
              title={
                singleSelectedLine
                  ? `Set selected line only to ${opt.maxWords} ${opt.maxWords === 1 ? 'word' : 'words'}`
                  : opt.description
              }
              onClick={() => onChangeSplitLevel(opt.maxWords)}
              className={`rounded-md py-1 text-xs font-semibold transition-colors ${
                activeSplitDisplayCount === opt.maxWords
                  ? 'bg-[#6c5ce7] text-white'
                  : 'bg-[#24243a] text-[#a0a0b8] hover:bg-[#2f2f4d] hover:text-white'
              }`}
            >
              {opt.shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Bulk Select All + Quick Timing Sync Nudge Bar */}
      {totalLines > 0 && (
        <div className="space-y-1.5 border-b border-[#2a2a3e] bg-[#14141e] px-3 py-2">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={allSelected ? onClearSelection : onSelectAllLines}
              className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                allSelected
                  ? 'bg-[#6c5ce7] text-white'
                  : 'bg-[#24243a] text-[#c7c0ff] hover:bg-[#2f2f4d] hover:text-white'
              }`}
            >
              {allSelected ? <CheckSquare size={14} /> : <Square size={14} />}
              <span>{allSelected ? 'Deselect All' : 'Select All'}</span>
            </button>
            <span className="text-[11px] text-[#a0a0b8]">
              {selectedCount} / {totalLines} selected
            </span>
          </div>

          <div className="flex items-center justify-between gap-1 text-[10px]">
            <span className="flex items-center gap-1 text-[#8e8ea8]">
              <Clock size={10} />
              Sync {selectedCount > 0 ? `(${selectedCount})` : '(All)'}:
            </span>
            <div className="flex items-center gap-1">
              {[
                { delta: -0.25, label: '-0.25s' },
                { delta: -0.1, label: '-0.1s' },
                { delta: 0.1, label: '+0.1s' },
                { delta: 0.25, label: '+0.25s' },
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onClick={() => shiftSelectedTimings(btn.delta)}
                  title={`Shift ${selectedCount > 0 ? 'selected' : 'all'} captions by ${btn.label}`}
                  className="rounded bg-[#24243a] px-1.5 py-0.5 font-mono text-[10px] text-[#c7c0ff] hover:bg-[#6c5ce7] hover:text-white"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Line list */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {isTranscribing && (
          <div className="mb-2 flex items-center gap-2 rounded-md border border-[#6c5ce7]/40 bg-[#6c5ce7]/15 px-2.5 py-2 text-xs text-[#d6d1ff]">
            <Loader2 size={14} className="flex-shrink-0 animate-spin" />
            <span className="flex-1">
              {transcribeStatus || 'Generating Sinhala subtitles…'}
            </span>
            <button
              type="button"
              onClick={onCancelTranscribe}
              className="flex-shrink-0 rounded bg-[#24243a] px-1.5 py-0.5 text-[10px] font-medium text-red-300 hover:bg-red-500/20"
            >
              Cancel
            </button>
          </div>
        )}
        {!isTranscribing && transcribeError && (
          <div className="mb-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-200">
            {transcribeError}
          </div>
        )}
        {!isTranscribing && !transcribeError && transcribeStatus && (
          <div className="mb-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-xs text-emerald-200">
            {transcribeStatus}
          </div>
        )}
        {project.lines.length === 0 && (
          <div className="mt-6 rounded-xl border border-dashed border-[#2a2a3e] bg-[#14141e] p-4 text-center">
            <p className="text-xs font-medium text-[#c0c0d8]">
              No captions added yet
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-[#7c7c9a]">
              Choose an option above to add captions:
              <br />
              <strong className="text-[#c7c0ff]">AI Generate</strong>,{' '}
              <strong className="text-[#c7c0ff]">SRT Upload</strong>,{' '}
              <strong className="text-[#00cec9]">JSON Upload</strong>, or click{' '}
              <strong className="text-white">+</strong> to type manually.
            </p>
          </div>
        )}
        {project.lines.map((line) => {
          const isSelected = selectedLineIds.includes(line.id);
          const isSingleSelected = isSelected && selectedCount === 1;
          const lineText = line.words.map((w) => w.text).join(' ');

          return (
            <div
              key={line.id}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey) {
                  onToggleLineSelection(line.id);
                } else {
                  onSelectSingleLine(line.id);
                }
              }}
              className={`mb-1.5 cursor-pointer rounded-lg border p-3 transition-colors ${
                isSelected
                  ? 'border-[#6c5ce7] bg-[#24243a]'
                  : 'border-transparent bg-[#1a1a24] hover:border-[#2a2a3e] hover:bg-[#1f1f30]'
              }`}
            >
              {/* Timing + Selection row */}
              <div className="mb-2 flex items-center gap-1.5 text-xs text-[#a0a0b8]">
                <button
                  type="button"
                  title={isSelected ? 'Unselect line' : 'Select line'}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleLineSelection(line.id);
                  }}
                  className={`rounded p-0.5 ${
                    isSelected
                      ? 'text-[#8b7ef8]'
                      : 'text-[#5c5c7a] hover:text-white'
                  }`}
                >
                  {isSelected ? (
                    <CheckSquare size={14} />
                  ) : (
                    <Square size={14} />
                  )}
                </button>
                <Clock size={12} />
                <input
                  type="number"
                  step="0.1"
                  value={line.startSec}
                  onChange={(e) =>
                    updateLineTime(
                      line.id,
                      'startSec',
                      parseFloat(e.target.value) || 0
                    )
                  }
                  onClick={(e) => e.stopPropagation()}
                  className="w-14 rounded border border-[#2a2a3e] bg-[#0f0f14] px-1.5 py-0.5 text-xs text-white"
                />
                <span>→</span>
                <input
                  type="number"
                  step="0.1"
                  value={line.endSec}
                  onChange={(e) =>
                    updateLineTime(
                      line.id,
                      'endSec',
                      parseFloat(e.target.value) || 0
                    )
                  }
                  onClick={(e) => e.stopPropagation()}
                  className="w-14 rounded border border-[#2a2a3e] bg-[#0f0f14] px-1.5 py-0.5 text-xs text-white"
                />
                <span className="ml-auto flex items-center gap-1 truncate text-[10px] uppercase">
                  {line.wordLayout === 'vertical' && (
                    <span
                      title="Vertical Word Stack"
                      className="rounded bg-cyan-500/20 px-1 py-0.5 text-[9px] font-bold text-cyan-300"
                    >
                      V
                    </span>
                  )}
                  {line.depthEffect && (
                    <span className="rounded bg-[#6c5ce7]/30 px-1 py-0.5 text-[9px] font-bold text-[#c7c0ff]">
                      3D
                    </span>
                  )}
                  <span className="max-w-[92px] truncate">
                    {line.bilingualAnimation
                      ? (BILINGUAL_ANIMATION_STYLES.find(
                          (s) => s.id === line.bilingualAnimation
                        )?.shortLabel ?? line.bilingualAnimation)
                      : (line.stylePreset?.name ??
                        getCaptionPresetById(line.stylePresetId)?.name ??
                        line.preset)}
                  </span>
                </span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteLine(line.id);
                  }}
                  className="ml-0.5 rounded p-0.5 text-[#a0a0b8] hover:text-red-400"
                >
                  <Trash2 size={12} />
                </button>
              </div>

              {/* Text display / edit */}
              {singlishEnabled && isSingleSelected ? (
                <div className="space-y-1">
                  <input
                    type="text"
                    placeholder="Type in Singlish..."
                    value={singlishInputs[line.id] ?? ''}
                    onChange={(e) =>
                      handleSinglishInput(line.id, e.target.value)
                    }
                    onClick={(e) => e.stopPropagation()}
                    className="w-full rounded border border-[#6c5ce7]/40 bg-[#0f0f14] px-2 py-1 text-sm text-green-300 placeholder:text-[#4a4a6a]"
                  />
                  <div
                    className="min-h-[1.5em] text-sm text-white"
                    style={{ fontFamily: line.fontFamily }}
                  >
                    {lineText || (
                      <span className="text-[#4a4a6a]">
                        සිංහල පෙළ මෙහි පෙනේ
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  className="min-h-[1.5em] text-sm text-white"
                  style={{ fontFamily: line.fontFamily }}
                  contentEditable={isSingleSelected}
                  suppressContentEditableWarning
                  onBlur={(e) =>
                    updateLineText(
                      line.id,
                      e.currentTarget.textContent ?? lineText
                    )
                  }
                  onClick={(e) => {
                    if (isSingleSelected) e.stopPropagation();
                  }}
                >
                  {lineText}
                </div>
              )}

              {/* Per-Line Word Count + Key Word & Strike Controls (visible on single selected line) */}
              {isSingleSelected && line.words.length > 0 && (
                <div
                  className="mt-2 space-y-1.5 border-t border-[#2a2a3e]/70 pt-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Individual Line Word Count Stepper */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[9px] uppercase tracking-wider text-[#8e8ea8]">
                      Line Word Count
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={line.words.length <= 1}
                        onClick={() =>
                          onResizeLineWordCount(
                            line.id,
                            Math.max(1, line.words.length - 1)
                          )
                        }
                        title="Decrease word count of this line only"
                        className="rounded bg-[#14141e] p-0.5 text-[#c7c0ff] hover:bg-[#6c5ce7] hover:text-white disabled:opacity-35"
                      >
                        <Minus size={11} />
                      </button>
                      <span className="min-w-[2.2rem] text-center font-mono text-[10px] font-semibold text-white">
                        {line.words.length}w
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onResizeLineWordCount(line.id, line.words.length + 1)
                        }
                        title="Increase word count of this line only (pulls next word)"
                        className="rounded bg-[#14141e] p-0.5 text-[#c7c0ff] hover:bg-[#6c5ce7] hover:text-white"
                      >
                        <Plus size={11} />
                      </button>
                    </div>
                  </div>

                  {/* Interactive Word Selector for Word-Level Styling in Inspector */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-[#f472b6]">
                        <Paintbrush size={9} />
                        Style Word:
                      </span>
                      {selectedWordIds.length > 0 && (
                        <button
                          type="button"
                          onClick={onClearWordSelection}
                          className="text-[9px] text-[#a0a0b8] hover:text-white hover:underline"
                        >
                          Whole Line
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {line.words.map((w) => {
                        const isWordPicked = selectedWordIds.includes(w.id);
                        const hasStyle = hasCustomWordStyle(w);
                        const badgeColor = w.style?.bgColor ?? w.style?.textColor;
                        return (
                          <button
                            key={`${w.id}-style-pick`}
                            type="button"
                            onClick={(e) =>
                              onSelectWordInLine(
                                line.id,
                                w.id,
                                e.shiftKey || e.metaKey || e.ctrlKey
                              )
                            }
                            title="Click to style this word in the Style Inspector (Shift+click for multiple)"
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition-all ${
                              isWordPicked
                                ? 'bg-[#ec4899]/25 text-white ring-1 ring-[#f472b6]'
                                : hasStyle
                                  ? 'bg-[#2a2244] text-white ring-1 ring-[#6c5ce7]/60 hover:ring-[#f472b6]'
                                  : 'bg-[#14141e] text-[#c0c0d8] hover:bg-[#2a2a42] hover:text-white'
                            }`}
                            style={{
                              fontFamily: w.style?.fontFamily ?? line.fontFamily,
                            }}
                          >
                            {hasStyle && (
                              <span
                                className="h-1.5 w-1.5 flex-shrink-0 rounded-full"
                                style={{
                                  backgroundColor: badgeColor ?? '#f472b6',
                                }}
                              />
                            )}
                            <span>{w.text}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[9px] uppercase tracking-wider text-[#6d6d8a]">
                      Key Word:
                    </span>
                    {line.words.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => toggleWordKeyStar(line.id, w.id)}
                        title="Star word for emphasis (scale, gradient & glow)"
                        className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] transition-colors ${
                          w.isKeyWord
                            ? 'bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/50'
                            : 'bg-[#14141e] text-[#a0a0b8] hover:bg-[#2a2a42] hover:text-white'
                        }`}
                        style={{ fontFamily: line.fontFamily }}
                      >
                        <Star
                          size={9}
                          className={
                            w.isKeyWord ? 'fill-amber-300 text-amber-300' : ''
                          }
                        />
                        <span>{w.text}</span>
                      </button>
                    ))}
                  </div>
                  {line.bilingualAnimation === 'strikethrough_cancel' && (
                    <div className="flex w-full flex-wrap items-center gap-1 pt-0.5">
                      <span className="text-[9px] uppercase tracking-wider text-[#e56b73]">
                        Strike:
                      </span>
                      {line.words.map((w) => (
                        <button
                          key={`${w.id}-strike`}
                          type="button"
                          onClick={() => toggleWordStrikethrough(line.id, w.id)}
                          title="Toggle animated cancel strikethrough on this word"
                          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] transition-colors ${
                            w.strikethrough
                              ? 'bg-red-500/25 text-red-200 line-through ring-1 ring-red-500/60'
                              : 'bg-[#14141e] text-[#a0a0b8] hover:bg-[#2a2a42] hover:text-white'
                          }`}
                          style={{ fontFamily: line.fontFamily }}
                        >
                          <Strikethrough size={9} />
                          <span>{w.text}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default SubtitleEditorPane;
