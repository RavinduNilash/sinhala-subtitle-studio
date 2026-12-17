'use client';

import React from 'react';
import { Keyboard, X } from 'lucide-react';

export interface ShortcutItem {
  keys: string[];
  label: string;
  description: string;
}

export interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Playback & Timeline',
    items: [
      {
        keys: ['Space'],
        label: 'Play / Pause',
        description: 'Toggle video preview playback',
      },
      {
        keys: ['←', '→'],
        label: 'Step 1 Frame',
        description: 'Move backward or forward by 1 frame',
      },
      {
        keys: ['Shift', '← / →'],
        label: 'Jump ±1s',
        description: 'Jump backward or forward by 1 second',
      },
      {
        keys: ['J', 'K', 'L'],
        label: 'Shuttle Control',
        description: 'Back 2s (J), Pause (K), Forward 2s (L)',
      },
      {
        keys: ['M'],
        label: 'Mute / Unmute',
        description: 'Toggle preview audio mute',
      },
    ],
  },
  {
    title: 'Subtitles & Word Layout',
    items: [
      {
        keys: ['↑', '↓'],
        label: 'Prev / Next Line',
        description: 'Select previous or next subtitle line & jump preview to it',
      },
      {
        keys: ['⌘ / Ctrl', 'A'],
        label: 'Select All Lines',
        description: 'Select all subtitle lines for bulk style edits',
      },
      {
        keys: ['H', 'V'],
        label: 'Horizontal / Vertical',
        description: 'Switch selected line(s) word popup flow',
      },
      {
        keys: ['[', ']'],
        label: 'Sync Timing ±0.1s',
        description: 'Nudge selected subtitle line(s) earlier or later by 0.1s',
      },
      {
        keys: ['N'],
        label: 'New Line',
        description: 'Add a new subtitle line manually',
      },
      {
        keys: ['Del / ⌫'],
        label: 'Delete Selected',
        description: 'Remove currently selected subtitle line(s)',
      },
    ],
  },
  {
    title: 'Bottom Color Fade',
    items: [
      {
        keys: ['F'],
        label: 'Toggle Bottom Fade',
        description: 'Turn Bottom Color Fade effect ON or OFF',
      },
      {
        keys: ['T'],
        label: 'Show / Hide Trim Panel',
        description: 'Show or hide the Bottom Fade Trim timeline under preview',
      },
      {
        keys: ['I', 'O'],
        label: 'Set Fade In / Out',
        description: 'Trim active fade part start (I) or end (O) to current frame',
      },
    ],
  },
  {
    title: 'Workspace & Export',
    items: [
      {
        keys: ['G'],
        label: 'Safe Zone Grid',
        description: 'Show or hide safe-zone framing guides',
      },
      {
        keys: ['S'],
        label: 'Singlish Mode',
        description: 'Toggle live Singlish-to-Sinhala typing',
      },
      {
        keys: ['⌘ / Ctrl', 'E'],
        label: 'Export MP4 / Files',
        description: 'Open the MP4 video & subtitle export modal',
      },
      {
        keys: ['?'],
        label: 'Shortcuts Help',
        description: 'Open or close this keyboard shortcuts cheatsheet',
      },
      {
        keys: ['Esc'],
        label: 'Close / Deselect',
        description: 'Close open modal or clear active selection',
      },
    ],
  },
];

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-[#2a2a3e] bg-[#161622] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#2a2a3e] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Keyboard size={18} className="text-[#8b7ef8]" />
            <h2 className="text-sm font-semibold text-white">
              Keyboard Shortcuts
            </h2>
            <span className="rounded bg-[#24243a] px-2 py-0.5 text-[10px] text-[#a0a0b8]">
              Disabled automatically while typing text
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-[#a0a0b8] hover:bg-[#24243a] hover:text-white"
            title="Close (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        {/* Shortcut Groups Grid */}
        <div className="grid max-h-[72vh] grid-cols-1 gap-4 overflow-y-auto p-5 md:grid-cols-2">
          {SHORTCUT_GROUPS.map((group) => (
            <div
              key={group.title}
              className="rounded-lg border border-[#2a2a3e] bg-[#101018] p-3"
            >
              <h3 className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#b5acff]">
                {group.title}
              </h3>
              <div className="space-y-2">
                {group.items.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-start justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-white">{item.label}</div>
                      <div className="text-[10px] leading-snug text-[#8e8ea8]">
                        {item.description}
                      </div>
                    </div>
                    <div className="flex flex-shrink-0 items-center gap-1 pt-0.5">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="rounded border border-[#3a3a58] bg-[#1e1e30] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#e8e8f8]"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default ShortcutsModal;
