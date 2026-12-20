import { createDefaultState } from '../core/presets';
import type { AppState } from '../types/schema';

const STORAGE_KEY = 'ssfk_v1_state';

export function hasSavedState(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function loadState(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (parsed.version !== 1 || !parsed.space || !Array.isArray(parsed.products)) {
      return createDefaultState();
    }
    return parsed as AppState;
  } catch {
    return createDefaultState();
  }
}

export function saveState(state: AppState): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function downloadStateJson(state: AppState): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = state.space.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  a.href = url;
  a.download = `fit-kit-measurements-${slug || 'space'}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function parseStateJsonFile(file: File): Promise<AppState> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<AppState>;
  if (
    parsed.version !== 1 ||
    !parsed.space ||
    !Array.isArray(parsed.products) ||
    parsed.products.length !== 3
  ) {
    throw new Error('This file is not a valid Small Space Fit Kit save file.');
  }
  return parsed as AppState;
}
