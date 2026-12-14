import type { CaptionStylePreset, SavedCustomLook } from '@/types/captionStyles';

const STORAGE_KEY = 'sinhala-subtitle-studio:saved-looks:v1';

export function loadSavedCustomLooks(): SavedCustomLook[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedCustomLook =>
        Boolean(item && typeof item.id === 'string' && item.preset && item.preset.typography)
    );
  } catch {
    return [];
  }
}

export function saveCustomLook(
  name: string,
  preset: CaptionStylePreset
): SavedCustomLook[] {
  const existing = loadSavedCustomLooks();
  const id = `custom-${Date.now()}`;
  const cleanName = name.trim() || 'Custom Look';
  const entry: SavedCustomLook = {
    id,
    name: cleanName,
    createdAt: Date.now(),
    preset: {
      ...preset,
      id,
      name: cleanName,
    },
  };
  const next = [entry, ...existing];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function deleteCustomLook(id: string): SavedCustomLook[] {
  const next = loadSavedCustomLooks().filter((item) => item.id !== id);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}
