'use client';

import React, { useState, useCallback } from 'react';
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
} from 'lucide-react';
import type { CaptionLine, VideoProject } from '@/types/caption';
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
  onChangeSplitLevel: (level: CaptionSplitLevel) => void;
  onUpdateProject: (updater: (prev: VideoProject) => VideoProject) => void;
  onToggleSinglish: () => void;
  onTranscribeFile: (file: File) => void;
}

const SubtitleEditorPane: React.FC<SubtitleEditorPaneProps> = ({
  project,
  selectedLineIds,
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
  onChangeSplitLevel,
  onUpdateProject,
  onToggleSinglish,
  onTranscribeFile,
}) => {
  const [singlishInputs, setSinglishInputs] = useState<
    Record<string, string>
  >({});

  const totalLines = project.lines.length;
  const selectedCount = selectedLineIds.length;
  const allSelected = totalLines > 0 && selectedCount === totalLines;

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
          );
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
          const words = textToWordTokens(l.id, newText, l.startSec, l.endSec);
          return { ...l, words };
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
            onClick={handleAutoTranscribeClick}
            disabled={isTranscribing}
            title={
              uploadedFile
                ? 'Re-generate Sinhala subtitles from uploaded video'
                : 'Auto-transcribe video/audio in Sinhala'
            }
            className="flex items-center gap-1 rounded-md bg-[#6c5ce7]/20 px-2 py-1 text-xs font-medium text-[#b5acff] hover:bg-[#6c5ce7] hover:text-white disabled:opacity-50"
          >
            {isTranscribing ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Sparkles size={14} />
            )}
            <span>AI</span>
          </button>
          <button
            onClick={addLine}
            title="Add subtitle line"
            className="rounded-md p-1.5 text-[#a0a0b8] hover:bg-[#24243a] hover:text-white"
          >
            <Plus size={16} />
          </button>
        </div>
      </div>

      {/* Subtitle Separation Level (Words per line) */}
      <div className="border-b border-[#2a2a3e] bg-[#14141e] px-3 py-2">
        <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#a0a0b8]">
          <span className="flex items-center gap-1 font-medium">
            <SplitSquareHorizontal size={12} className="text-[#8b7ef8]" />
            Words / Line
          </span>
          <span className="text-[10px] text-[#c7c0ff]">
            {
              CAPTION_SPLIT_LEVELS.find((l) => l.maxWords === splitLevel)
                ?.label
            }
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1">
          {CAPTION_SPLIT_LEVELS.map((opt) => (
            <button
              key={opt.maxWords}
              type="button"
              title={opt.description}
              onClick={() => onChangeSplitLevel(opt.maxWords)}
              className={`rounded-md py-1 text-xs font-semibold transition-colors ${
                splitLevel === opt.maxWords
                  ? 'bg-[#6c5ce7] text-white'
                  : 'bg-[#24243a] text-[#a0a0b8] hover:bg-[#2f2f4d] hover:text-white'
              }`}
            >
              {opt.shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Bulk Select All Bar */}
      {totalLines > 0 && (
        <div className="flex items-center justify-between border-b border-[#2a2a3e] bg-[#14141e] px-3 py-2">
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
      )}

      {/* Line list */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {isTranscribing && (
          <div className="mb-2 flex items-center gap-2 rounded-md border border-[#6c5ce7]/40 bg-[#6c5ce7]/15 px-2.5 py-2 text-xs text-[#d6d1ff]">
            <Loader2 size={14} className="flex-shrink-0 animate-spin" />
            <span>{transcribeStatus || 'Generating Sinhala subtitles…'}</span>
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
          <div className="mt-8 text-center text-sm text-[#4a4a6a]">
            No subtitle lines yet.
            <br />
            Upload a video to auto-generate Sinhala subtitles, or click{' '}
            <strong>+</strong>.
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
                <span className="ml-auto flex items-center gap-1 text-[10px] uppercase">
                  {line.depthEffect && (
                    <span className="rounded bg-[#6c5ce7]/30 px-1 py-0.5 text-[9px] font-bold text-[#c7c0ff]">
                      3D
                    </span>
                  )}
                  {line.preset}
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
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default SubtitleEditorPane;
