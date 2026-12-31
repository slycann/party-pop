// Small settings and records kept on this device (localStorage).

const KEY = 'party-pop.v1';

interface SaveData {
  best: number;
  muted: boolean;
  /** Last initials entered for the leaderboard. */
  initials: string;
  /** Has popped a chain by dragging, so the "how to play" note can stop. */
  taughtDrag: boolean;
  /** Has set off a Color Bomb, so the note about tapping it can stop. */
  taughtBomb: boolean;
}

const defaults: SaveData = { best: 0, muted: false, initials: '', taughtDrag: false, taughtBomb: false };

/** Reads JSON from localStorage, or null if it's missing, broken or blocked. */
export function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode, or full */
  }
}

export const save: SaveData = { ...defaults, ...readJson<Partial<SaveData>>(KEY) };

export function saveNow(): void {
  writeJson(KEY, save);
}
