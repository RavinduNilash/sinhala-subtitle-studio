'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Contrast,
  Plus,
  RotateCcw,
  Trash2,
  ArrowRightToLine,
  ArrowLeftToLine,
} from 'lucide-react';
import type {
  BottomFadeConfig,
  BottomFadeRange,
  CaptionLine,
} from '@/types/caption';

interface BottomFadeTimelineBarProps {
  bottomFade: BottomFadeConfig;
  durationSec: number;
  currentSec: number;
  lines: CaptionLine[];
  onSeekToSec: (sec: number) => void;
  onUpdateBottomFade: (updates: Partial<BottomFadeConfig>) => void;
}

type DragMode = 'scrub' | 'move' | 'trim-start' | 'trim-end';

interface DragState {
  mode: DragMode;
  rangeId: string | null;
  initialStartSec: number;
  initialEndSec: number;
  pointerOriginSec: number;
  baseRanges: BottomFadeRange[];
}

function formatTime(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function roundTenth(v: number): number {
  return Number(v.toFixed(2));
}

const MIN_RANGE_SEC = 0.2;

/**
 * Interactive visual timeline trimmer right underneath the video preview so users
 * can scrub the video, trim the Bottom Color Fade start/end handles live, and add
 * fade segments for specific parts of the video only.
 */
const BottomFadeTimelineBar: React.FC<BottomFadeTimelineBarProps> = ({
  bottomFade,
  durationSec,
  currentSec,
  lines,
  onSeekToSec,
  onUpdateBottomFade,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);

  const safeDuration = Math.max(0.5, durationSec);
  const isFullVideo = !bottomFade.ranges || bottomFade.ranges.length === 0;

  // Render either explicit trimmed ranges or a single full-video virtual range
  const displayRanges: BottomFadeRange[] = useMemo(() => {
    if (bottomFade.ranges && bottomFade.ranges.length > 0) {
      return bottomFade.ranges;
    }
    return [
      {
        id: 'full-video-range',
        startSec: 0,
        endSec: safeDuration,
      },
    ];
  }, [bottomFade.ranges, safeDuration]);

  const [activeRangeId, setActiveRangeId] = useState<string>(
    displayRanges[0]?.id ?? 'full-video-range'
  );

  useEffect(() => {
    if (!displayRanges.some((r) => r.id === activeRangeId)) {
      setActiveRangeId(displayRanges[0]?.id ?? 'full-video-range');
    }
  }, [displayRanges, activeRangeId]);

  const activeRange =
    displayRanges.find((r) => r.id === activeRangeId) ?? displayRanges[0];

  const clientXToSec = useCallback(
    (clientX: number): number => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return 0;
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
      return roundTenth(ratio * safeDuration);
    },
    [safeDuration]
  );

  const commitRanges = useCallback(
    (nextRanges: BottomFadeRange[]) => {
      const sorted = [...nextRanges].sort((a, b) => a.startSec - b.startSec);
      onUpdateBottomFade({ ranges: sorted });
    },
    [onUpdateBottomFade]
  );

  const startDrag = useCallback(
    (
      e: React.PointerEvent,
      mode: DragMode,
      range?: BottomFadeRange
    ) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      const pointerSec = clientXToSec(e.clientX);

      if (mode === 'scrub') {
        dragRef.current = {
          mode: 'scrub',
          rangeId: null,
          initialStartSec: 0,
          initialEndSec: 0,
          pointerOriginSec: pointerSec,
          baseRanges: displayRanges,
        };
        onSeekToSec(pointerSec);
        return;
      }

      if (!range) return;

      // Materialize full-video virtual range into a real editable range on first drag
      const materializedId =
        range.id === 'full-video-range' ? `fade-${Date.now()}` : range.id;
      const materializedRanges =
        isFullVideo
          ? [{ id: materializedId, startSec: 0, endSec: safeDuration }]
          : displayRanges.map((r) => ({ ...r }));

      setActiveRangeId(materializedId);
      dragRef.current = {
        mode,
        rangeId: materializedId,
        initialStartSec: range.startSec,
        initialEndSec: range.endSec,
        pointerOriginSec: pointerSec,
        baseRanges: materializedRanges,
      };
    },
    [clientXToSec, displayRanges, isFullVideo, onSeekToSec, safeDuration]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;

      const sec = clientXToSec(e.clientX);

      if (drag.mode === 'scrub') {
        onSeekToSec(sec);
        return;
      }

      if (!drag.rangeId) return;

      let nextStart = drag.initialStartSec;
      let nextEnd = drag.initialEndSec;

      if (drag.mode === 'trim-start') {
        nextStart = roundTenth(
          clamp(sec, 0, Math.max(0, drag.initialEndSec - MIN_RANGE_SEC))
        );
        onSeekToSec(nextStart);
      } else if (drag.mode === 'trim-end') {
        nextEnd = roundTenth(
          clamp(
            sec,
            Math.min(safeDuration, drag.initialStartSec + MIN_RANGE_SEC),
            safeDuration
          )
        );
        onSeekToSec(nextEnd);
      } else if (drag.mode === 'move') {
        const delta = sec - drag.pointerOriginSec;
        const len = drag.initialEndSec - drag.initialStartSec;
        const clampedStart = clamp(
          drag.initialStartSec + delta,
          0,
          Math.max(0, safeDuration - len)
        );
        nextStart = roundTenth(clampedStart);
        nextEnd = roundTenth(Math.min(safeDuration, clampedStart + len));
        onSeekToSec(nextStart);
      }

      const updated = drag.baseRanges.map((r) =>
        r.id === drag.rangeId
          ? { ...r, startSec: nextStart, endSec: nextEnd }
          : r
      );
      commitRanges(updated);
    },
    [clientXToSec, commitRanges, onSeekToSec, safeDuration]
  );

  const endDrag = useCallback((e: React.PointerEvent) => {
    if (dragRef.current) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      dragRef.current = null;
    }
  }, []);

  /** Add a new trimmed fade segment starting right at the current video playhead */
  const handleAddPartAtPlayhead = useCallback(() => {
    const defaultLen = Math.min(3.5, Math.max(1.2, safeDuration * 0.25));
    const startSec = roundTenth(
      clamp(currentSec, 0, Math.max(0, safeDuration - MIN_RANGE_SEC))
    );
    const endSec = roundTenth(Math.min(safeDuration, startSec + defaultLen));
    const newRange: BottomFadeRange = {
      id: `fade-${Date.now()}`,
      startSec,
      endSec: Math.max(endSec, roundTenth(Math.min(safeDuration, startSec + MIN_RANGE_SEC))),
    };

    const existing = bottomFade.ranges ?? [];
    commitRanges([...existing, newRange]);
    setActiveRangeId(newRange.id);
    onSeekToSec(newRange.startSec);
  }, [bottomFade.ranges, commitRanges, currentSec, onSeekToSec, safeDuration]);

  /** Snap the selected segment's start (In) or end (Out) to the live video playhead */
  const handleSnapBoundaryToPlayhead = useCallback(
    (which: 'start' | 'end') => {
      if (!activeRange) return;
      const playSec = roundTenth(clamp(currentSec, 0, safeDuration));
      const baseId =
        activeRange.id === 'full-video-range'
          ? `fade-${Date.now()}`
          : activeRange.id;
      const baseList = isFullVideo
        ? [{ id: baseId, startSec: 0, endSec: safeDuration }]
        : displayRanges;

      const updated = baseList.map((r) => {
        if (r.id !== baseId) return r;
        if (which === 'start') {
          const nextStart = Math.min(playSec, Math.max(0, r.endSec - MIN_RANGE_SEC));
          return { ...r, startSec: roundTenth(nextStart) };
        }
        const nextEnd = Math.max(playSec, Math.min(safeDuration, r.startSec + MIN_RANGE_SEC));
        return { ...r, endSec: roundTenth(nextEnd) };
      });
      setActiveRangeId(baseId);
      commitRanges(updated);
    },
    [
      activeRange,
      commitRanges,
      currentSec,
      displayRanges,
      isFullVideo,
      safeDuration,
    ]
  );

  const handleDeleteRange = useCallback(
    (rangeId: string) => {
      if (isFullVideo) {
        onUpdateBottomFade({ enabled: false });
        return;
      }
      const remaining = (bottomFade.ranges ?? []).filter((r) => r.id !== rangeId);
      if (remaining.length === 0) {
        onUpdateBottomFade({ enabled: false, ranges: undefined });
      } else {
        commitRanges(remaining);
      }
    },
    [bottomFade.ranges, commitRanges, isFullVideo, onUpdateBottomFade]
  );

  const handleResetFullVideo = useCallback(() => {
    onUpdateBottomFade({ ranges: undefined });
  }, [onUpdateBottomFade]);

  const playheadPct = clamp((currentSec / safeDuration) * 100, 0, 100);

  return (
    <div className="border-t border-[#2a2a3e] bg-[#141420] px-4 py-2.5">
      {/* Header row: Title, status, quick trim actions */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Contrast size={13} className="text-[#8b7ef8]" />
          <span className="text-[11px] font-semibold text-white">
            Bottom Fade Trim
          </span>
          <span className="rounded bg-[#24243a] px-1.5 py-0.5 font-mono text-[10px] text-[#c7c0ff]">
            {isFullVideo
              ? 'Full Video'
              : `${displayRanges.length} ${displayRanges.length === 1 ? 'Part' : 'Parts'}`}
          </span>
          <span className="font-mono text-[10px] text-[#8e8ea8]">
            Playhead {formatTime(currentSec)} / {formatTime(safeDuration)}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleSnapBoundaryToPlayhead('start')}
            title="Trim selected fade part start to current video frame"
            className="flex items-center gap-1 rounded bg-[#24243a] px-1.5 py-1 text-[10px] font-medium text-[#c7c0ff] hover:bg-[#6c5ce7] hover:text-white"
          >
            <ArrowRightToLine size={11} />
            Set In
          </button>
          <button
            type="button"
            onClick={() => handleSnapBoundaryToPlayhead('end')}
            title="Trim selected fade part end to current video frame"
            className="flex items-center gap-1 rounded bg-[#24243a] px-1.5 py-1 text-[10px] font-medium text-[#c7c0ff] hover:bg-[#6c5ce7] hover:text-white"
          >
            <ArrowLeftToLine size={11} />
            Set Out
          </button>
          <button
            type="button"
            onClick={handleAddPartAtPlayhead}
            title="Add a bottom color fade segment starting at the current video playhead"
            className="flex items-center gap-1 rounded bg-[#6c5ce7] px-2 py-1 text-[10px] font-medium text-white hover:bg-[#7c6cf7]"
          >
            <Plus size={11} />
            Add Part
          </button>
          {!isFullVideo && (
            <button
              type="button"
              onClick={handleResetFullVideo}
              title="Reset bottom fade to cover the entire video"
              className="flex items-center gap-1 rounded bg-[#24243a] px-1.5 py-1 text-[10px] text-[#a0a0b8] hover:text-white"
            >
              <RotateCcw size={10} />
              Full
            </button>
          )}
        </div>
      </div>

      {/* Visual interactive timeline track */}
      <div
        ref={trackRef}
        onPointerDown={(e) => startDrag(e, 'scrub')}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="relative h-10 w-full cursor-pointer select-none overflow-hidden rounded-lg border border-[#2a2a3e] bg-[#0b0b12]"
      >
        {/* Subtle subtitle cue bars along the bottom so you can align fades to captions */}
        {lines.map((line) => {
          const leftPct = clamp((line.startSec / safeDuration) * 100, 0, 100);
          const widthPct = clamp(
            ((line.endSec - line.startSec) / safeDuration) * 100,
            0.6,
            100 - leftPct
          );
          return (
            <div
              key={line.id}
              title={line.words.map((w) => w.text).join(' ')}
              style={{
                left: `${leftPct}%`,
                width: `${widthPct}%`,
              }}
              className="pointer-events-none absolute bottom-0.5 h-1.5 rounded-full bg-[#6c5ce7]/45"
            />
          );
        })}

        {/* Draggable & trimmable Bottom Color Fade range bars */}
        {displayRanges.map((range, idx) => {
          const leftPct = clamp((range.startSec / safeDuration) * 100, 0, 100);
          const widthPct = clamp(
            ((range.endSec - range.startSec) / safeDuration) * 100,
            1.5,
            100 - leftPct
          );
          const isSelected = activeRange?.id === range.id;

          return (
            <div
              key={range.id}
              onPointerDown={(e) => startDrag(e, 'move', range)}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              style={{
                left: `${leftPct}%`,
                width: `${widthPct}%`,
              }}
              title={`Part ${idx + 1}: ${formatTime(range.startSec)} → ${formatTime(range.endSec)} (drag body to move, drag edges to trim)`}
              className={`group absolute top-1 bottom-2.5 flex cursor-grab items-center justify-center rounded-md border active:cursor-grabbing ${
                isSelected
                  ? 'border-[#a79bff] bg-[#6c5ce7]/35 ring-1 ring-[#8b7ef8]'
                  : 'border-[#6c5ce7]/60 bg-[#6c5ce7]/20 hover:bg-[#6c5ce7]/30'
              }`}
            >
              {/* Color swatch bar inside segment */}
              <div
                className="pointer-events-none absolute inset-x-2 bottom-0.5 h-1 rounded-full opacity-90"
                style={{ backgroundColor: bottomFade.color }}
              />

              {/* Left trim handle */}
              <div
                onPointerDown={(e) => startDrag(e, 'trim-start', range)}
                onPointerMove={handlePointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                title="Drag to trim fade start"
                className="absolute inset-y-0 left-0 flex w-2.5 cursor-ew-resize items-center justify-center rounded-l-md bg-[#8b7ef8]/90 hover:bg-white"
              >
                <span className="h-3.5 w-0.5 rounded-full bg-[#0f0f14]" />
              </div>

              {/* Segment time label */}
              <span className="pointer-events-none truncate px-3 font-mono text-[9px] font-semibold text-white drop-shadow">
                {formatTime(range.startSec)}–{formatTime(range.endSec)}
              </span>

              {/* Right trim handle */}
              <div
                onPointerDown={(e) => startDrag(e, 'trim-end', range)}
                onPointerMove={handlePointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                title="Drag to trim fade end"
                className="absolute inset-y-0 right-0 flex w-2.5 cursor-ew-resize items-center justify-center rounded-r-md bg-[#8b7ef8]/90 hover:bg-white"
              >
                <span className="h-3.5 w-0.5 rounded-full bg-[#0f0f14]" />
              </div>
            </div>
          );
        })}

        {/* Live Video Playhead Scrubber */}
        <div
          style={{ left: `${playheadPct}%` }}
          className="pointer-events-none absolute inset-y-0 z-20 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)]"
        >
          <div className="absolute -top-0.5 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 bg-white" />
        </div>
      </div>

      {/* Active segment chips + quick delete */}
      {!isFullVideo && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {displayRanges.map((r, idx) => {
            const isSelected = activeRange?.id === r.id;
            return (
              <div
                key={r.id}
                onClick={() => {
                  setActiveRangeId(r.id);
                  onSeekToSec(r.startSec);
                }}
                className={`flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                  isSelected
                    ? 'bg-[#6c5ce7] text-white'
                    : 'bg-[#24243a] text-[#c0c0d8] hover:text-white'
                }`}
              >
                <span>
                  #{idx + 1} {formatTime(r.startSec)}→{formatTime(r.endSec)}
                </span>
                <button
                  type="button"
                  title="Remove this fade part"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteRange(r.id);
                  }}
                  className="ml-0.5 rounded p-0.5 hover:bg-black/25 hover:text-red-200"
                >
                  <Trash2 size={10} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default BottomFadeTimelineBar;
