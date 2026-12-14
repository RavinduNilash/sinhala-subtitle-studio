'use client';

import React, { useMemo, useState } from 'react';
import { BookmarkPlus, Sparkles, Trash2, Check } from 'lucide-react';
import {
  STYLE_FAMILIES,
  type CaptionStylePreset,
  type SavedCustomLook,
  type StyleFamily,
} from '@/types/captionStyles';
import { CAPTION_PRESETS } from '@/data/captionPresets';
import {
  colorWithAlpha,
  hasLineContainerBox,
  isDarkHexColor,
} from '@/lib/captionStyleEngine';

type GalleryTab = 'All' | StyleFamily | 'Saved';

interface CaptionStyleGalleryProps {
  activePresetId?: string;
  savedLooks: SavedCustomLook[];
  onSelectPreset: (preset: CaptionStylePreset) => void;
  onSaveCurrentLook: (name: string) => void;
  onDeleteSavedLook: (id: string) => void;
}

/** Mini live Sinhala preview swatch styled from the exact CaptionStylePreset */
const PresetMiniSwatch: React.FC<{ preset: CaptionStylePreset }> = ({
  preset,
}) => {
  const { typography, palette, motion } = preset;
  const isLineBox = hasLineContainerBox(preset);
  const isSliding = Boolean(motion.slidingBox);
  const isMarker = motion.entry === 'marker-swipe';

  const hasGradientKey = Boolean(palette.keyWordGradient);
  const gradientBg = palette.keyWordGradient
    ? `linear-gradient(135deg, ${palette.keyWordGradient.join(', ')})`
    : undefined;

  const pillBg =
    (isSliding || isMarker) && palette.boxColor ? palette.boxColor : undefined;
  const lineBoxBg = isLineBox
    ? palette.boxGradient
      ? `linear-gradient(135deg, ${palette.boxGradient[0]}, ${palette.boxGradient[1]})`
      : palette.boxColor
    : undefined;

  const accentTextColor =
    pillBg && palette.spokenWordColor
      ? palette.spokenWordColor
      : palette.keyWordColor ?? palette.spokenWordColor ?? palette.textColor;

  const isDarkAccent = isDarkHexColor(accentTextColor);

  let textShadow: string | undefined;
  if (motion.ambient === '3d-extrude') {
    textShadow = '1px 1px 0 #92400E, 2px 2px 0 #451A03';
  } else if (motion.ambient === 'color-split') {
    textShadow = '-1.5px 0 0 #00F0FF, 1.5px 0 0 #FF0055';
  } else if (
    (motion.ambient === 'glow' || motion.ambient === 'breathing-glow') &&
    palette.shadowColor
  ) {
    textShadow = `0 0 8px ${colorWithAlpha(palette.shadowColor, 0.85)}`;
  } else if (!isDarkAccent && palette.shadowColor) {
    textShadow = `0 1px 4px ${palette.shadowColor}`;
  }

  return (
    <div className="relative flex h-9 w-full items-center justify-center overflow-hidden rounded bg-[#0a0a12] px-1.5">
      <div
        className="inline-flex items-center gap-1"
        style={{
          fontFamily: `"${typography.sinhalaFont}", "Noto Sans Sinhala", sans-serif`,
          fontWeight: Math.min(800, typography.fontWeight),
          background: lineBoxBg,
          borderRadius: isLineBox
            ? Math.min(8, palette.boxRadiusPx ?? 6)
            : undefined,
          padding: isLineBox ? '2px 7px' : undefined,
          border:
            isLineBox && palette.boxBorderColor
              ? `1px solid ${palette.boxBorderColor}`
              : undefined,
          transform:
            palette.boxTiltDeg && isLineBox
              ? `rotate(${palette.boxTiltDeg}deg)`
              : undefined,
        }}
      >
        <span
          className="text-[11px] leading-[1.35]"
          style={{
            color: palette.textColor,
            WebkitTextStroke:
              !isLineBox && (palette.strokeWidthPx ?? 0) >= 3
                ? `0.6px ${palette.strokeColor ?? '#000'}`
                : undefined,
          }}
        >
          සිංහල
        </span>
        <span
          className="relative inline-block text-[12px] leading-[1.35]"
          style={{
            padding: pillBg ? '0px 5px' : undefined,
            borderRadius: pillBg
              ? Math.min(999, palette.boxRadiusPx ?? 6)
              : undefined,
            backgroundColor: pillBg,
            border:
              pillBg && palette.boxBorderColor
                ? `1px solid ${palette.boxBorderColor}`
                : undefined,
            transform:
              palette.boxTiltDeg && !isLineBox
                ? `rotate(${palette.boxTiltDeg}deg)`
                : undefined,
            color: hasGradientKey ? 'transparent' : accentTextColor,
            backgroundImage: hasGradientKey ? gradientBg : undefined,
            WebkitBackgroundClip: hasGradientKey ? 'text' : undefined,
            backgroundClip: hasGradientKey ? 'text' : undefined,
            textShadow: hasGradientKey ? undefined : textShadow,
            borderBottom: palette.underlineColor
              ? `2.5px solid ${palette.underlineColor}`
              : undefined,
          }}
        >
          ස්ටයිල්
        </span>
      </div>
    </div>
  );
};

const CaptionStyleGallery: React.FC<CaptionStyleGalleryProps> = ({
  activePresetId,
  savedLooks,
  onSelectPreset,
  onSaveCurrentLook,
  onDeleteSavedLook,
}) => {
  const [activeTab, setActiveTab] = useState<GalleryTab>('Trending');
  const [isSaving, setIsSaving] = useState(false);
  const [lookName, setLookName] = useState('');

  const tabs: Array<{ id: GalleryTab; label: string; count: number }> = useMemo(
    () => [
      { id: 'All', label: 'All', count: CAPTION_PRESETS.length },
      ...STYLE_FAMILIES.map((fam) => ({
        id: fam as GalleryTab,
        label: fam,
        count: CAPTION_PRESETS.filter((p) => p.family === fam).length,
      })),
      { id: 'Saved', label: 'Saved', count: savedLooks.length },
    ],
    [savedLooks.length]
  );

  const visiblePresets: Array<{
    preset: CaptionStylePreset;
    savedId?: string;
  }> = useMemo(() => {
    if (activeTab === 'Saved') {
      return savedLooks.map((look) => ({
        preset: look.preset,
        savedId: look.id,
      }));
    }
    if (activeTab === 'All') {
      return CAPTION_PRESETS.map((preset) => ({ preset }));
    }
    return CAPTION_PRESETS.filter((p) => p.family === activeTab).map(
      (preset) => ({ preset })
    );
  }, [activeTab, savedLooks]);

  const handleConfirmSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = lookName.trim();
    if (!trimmed) return;
    onSaveCurrentLook(trimmed);
    setLookName('');
    setIsSaving(false);
    setActiveTab('Saved');
  };

  return (
    <div className="space-y-2">
      {/* Header + Save Look trigger */}
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-1.5 text-xs font-semibold text-[#d6d1ff]">
          <Sparkles size={12} className="text-[#8b7ef8]" />
          Caption Styles ({CAPTION_PRESETS.length})
        </label>
        <button
          type="button"
          onClick={() => setIsSaving((v) => !v)}
          title="Save current style as a reusable custom look"
          className="flex items-center gap-1 rounded bg-[#24243a] px-1.5 py-0.5 text-[10px] font-medium text-[#c7c0ff] hover:bg-[#6c5ce7] hover:text-white"
        >
          <BookmarkPlus size={11} />
          Save Look
        </button>
      </div>

      {/* Inline Save Look form */}
      {isSaving && (
        <form
          onSubmit={handleConfirmSave}
          className="flex items-center gap-1.5 rounded-md border border-[#6c5ce7]/50 bg-[#141422] p-1.5"
        >
          <input
            type="text"
            value={lookName}
            onChange={(e) => setLookName(e.target.value)}
            placeholder="Name this look…"
            autoFocus
            className="min-w-0 flex-1 rounded border border-[#2a2a3e] bg-[#0f0f14] px-2 py-1 text-[11px] text-white placeholder:text-[#5c5c7a] focus:border-[#6c5ce7] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded bg-[#6c5ce7] p-1 text-white hover:bg-[#7c6cf7]"
            title="Save"
          >
            <Check size={12} />
          </button>
        </form>
      )}

      {/* Family filter pills */}
      <div className="flex flex-wrap gap-1">
        {tabs.map((tab) => {
          const isCurrent = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
                isCurrent
                  ? 'bg-[#6c5ce7] text-white'
                  : 'bg-[#24243a] text-[#a0a0b8] hover:text-white'
              }`}
            >
              {tab.label}
              {tab.id === 'Saved' && tab.count > 0 ? ` (${tab.count})` : ''}
            </button>
          );
        })}
      </div>

      {/* Preset grid */}
      {visiblePresets.length === 0 ? (
        <div className="rounded-md border border-dashed border-[#2a2a3e] bg-[#0f0f14] px-3 py-4 text-center text-[11px] text-[#6d6d8a]">
          No saved looks yet. Customize any style and click{' '}
          <strong className="text-[#c7c0ff]">Save Look</strong>.
        </div>
      ) : (
        <div className="grid max-h-64 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
          {visiblePresets.map(({ preset, savedId }) => {
            const isSelected = activePresetId === preset.id;
            return (
              <div
                key={savedId ?? preset.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectPreset(preset)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPreset(preset);
                  }
                }}
                title={`${preset.name} (${preset.family} · ${preset.timingMode} timing · ${preset.motion.entry})`}
                className={`group relative flex cursor-pointer flex-col gap-1 rounded-md border p-1.5 text-left transition-all ${
                  isSelected
                    ? 'border-[#8b7ef8] bg-[#24243a] ring-1 ring-[#6c5ce7]'
                    : 'border-[#2a2a3e] bg-[#12121a] hover:border-[#6c5ce7]/70 hover:bg-[#1c1c2b]'
                }`}
              >
                <PresetMiniSwatch preset={preset} />
                <div className="flex items-center justify-between gap-1 px-0.5">
                  <span className="truncate text-[10px] font-medium text-white">
                    {preset.name}
                  </span>
                  <span className="flex-shrink-0 rounded bg-[#24243a] px-1 py-0.2 text-[8px] font-semibold uppercase tracking-wide text-[#9a9ab5]">
                    {preset.timingMode}
                  </span>
                </div>
                {savedId && (
                  <button
                    type="button"
                    title="Delete saved look"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSavedLook(savedId);
                    }}
                    className="absolute right-1 top-1 hidden rounded bg-black/70 p-0.5 text-[#a0a0b8] hover:text-red-400 group-hover:block"
                  >
                    <Trash2 size={10} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default CaptionStyleGallery;
