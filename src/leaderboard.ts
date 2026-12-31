// The leaderboards. "This device" always works. The world board talks to the server in leaderboard/,
// and scores made offline wait on this device until they can be sent.

import { BOARD_SIZE, type Submission } from '../leaderboard/src/validate';
import type { Stats } from './game/party';
import { readJson, writeJson } from './save';

export { BOARD_SIZE, checkInitials, normalizeInitials } from '../leaderboard/src/validate';

/** The live server. Without one ('') only the "This device" board shows. */
const LIVE_URL = 'https://party-pop-leaderboard.color-trail-leaderboard.workers.dev';
/** `npm run dev` points this at the local test server, on whichever address the page was opened from. */
const DEV_PORT = import.meta.env.VITE_LEADERBOARD_PORT as string | undefined;
export const SERVER_URL: string = DEV_PORT && typeof location !== 'undefined' ? `http://${location.hostname}:${DEV_PORT}` : LIVE_URL;

const DEVICE_KEY = 'party-pop.device-board.v1';
const WORLD_KEY = 'party-pop.world-board.v1';
const QUEUE_KEY = 'party-pop.unsent.v1';
const MAX_QUEUE = 20;

export interface Entry {
  /** The server's id, or the run's id for scores kept on this device. */
  id: number | string;
  initials: string;
  score: number;
  popped: number;
  level: number;
  /** Waiting to be sent. */
  unsent?: boolean;
}

export type SendResult = { sent: true; rank: number; id: number } | { sent: false; reason: 'offline' | 'refused'; message: string };

const byScore = (a: Entry, b: Entry) => b.score - a.score;

/** Reached the server, but it said no. */
class Refused extends Error {
  constructor(
    message: string,
    /** False when trying again later could work (busy, or too many scores). */
    readonly forGood: boolean,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit, ms = 7000): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(SERVER_URL + path, { ...init, signal: ctl.signal, credentials: 'omit' });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Refused(data.error || `Leaderboard error ${res.status}`, res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export class Leaderboard {
  onChange: () => void = () => {};
  /** What came of sending a score, each time it's tried. */
  onResult: (runId: string, result: SendResult) => void = () => {};
  /** Last known world top 10 (kept for offline), or null if never loaded. */
  private top: Entry[] | null = readJson<Entry[]>(WORLD_KEY);
  private device: Entry[] = readJson<Entry[]>(DEVICE_KEY) ?? [];
  private queue: Submission[] = readJson<Submission[]>(QUEUE_KEY) ?? [];
  private flushing: Promise<Map<string, SendResult>> | null = null;
  /** Whether the last try reached the server. */
  online = true;

  get hasWorld(): boolean {
    return SERVER_URL !== '';
  }

  get unsent(): number {
    return this.queue.length;
  }

  /** The world board, with this device's unsent scores slotted in. Null if it was never loaded. */
  world(): Entry[] | null {
    if (!this.top && !this.queue.length) return null;
    const waiting: Entry[] = this.queue.map((s) => ({ id: s.runId, initials: s.initials, score: s.score, popped: s.popped, level: s.level, unsent: true }));
    return [...(this.top ?? []), ...waiting].sort(byScore).slice(0, BOARD_SIZE);
  }

  thisDevice(): Entry[] {
    return this.device;
  }

  private makes(list: Entry[] | null, score: number): boolean {
    return !list || list.length < BOARD_SIZE || score > list[list.length - 1].score;
  }

  /** True if this score belongs on either board, so it's worth asking for initials. */
  qualifies(score: number): boolean {
    return score > 0 && (this.makes(this.device, score) || (this.hasWorld && this.makes(this.world(), score)));
  }

  /** Loads the world board and sends anything that's waiting. */
  async refresh(): Promise<void> {
    if (!this.hasWorld) return;
    if (this.queue.length) await this.flush();
    try {
      this.setTop((await call<{ top: Entry[] }>(`/scores?limit=${BOARD_SIZE}`)).top);
      this.online = true;
    } catch {
      this.online = false; // keep showing the last one
    }
    this.onChange();
  }

  /** Saves a score on this device, then tries to send it to the world board. */
  async add(initials: string, s: Stats): Promise<{ runId: string; world: SendResult | null }> {
    const runId = newId();
    this.device = [...this.device, { id: runId, initials, score: s.score, popped: s.popped, level: s.level }].sort(byScore).slice(0, BOARD_SIZE);
    writeJson(DEVICE_KEY, this.device);
    if (!this.hasWorld) return { runId, world: null };
    this.queue.push({ runId, initials, ...s });
    // If a lot pile up, keep the best ones.
    this.queue = this.queue.sort((a, b) => b.score - a.score).slice(0, MAX_QUEUE);
    this.saveQueue();
    if (this.flushing) await this.flushing; // one already under way may have missed this score
    const world = (await this.flush()).get(runId) ?? { sent: false, reason: 'offline', message: '' };
    return { runId, world };
  }

  /** Sends waiting scores, best first. Stops at the first sign of being offline. */
  flush(): Promise<Map<string, SendResult>> {
    this.flushing ??= this.sendAll().finally(() => {
      this.flushing = null;
      this.onChange();
    });
    return this.flushing;
  }

  private async sendAll(): Promise<Map<string, SendResult>> {
    const results = new Map<string, SendResult>();
    const note = (runId: string, result: SendResult) => {
      results.set(runId, result);
      this.onResult(runId, result);
    };
    for (const s of [...this.queue]) {
      try {
        const r = await call<{ id: number; rank: number; top: Entry[] }>('/scores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) });
        note(s.runId, { sent: true, rank: r.rank, id: r.id });
        this.drop(s.runId);
        this.setTop(r.top);
        this.online = true;
      } catch (err) {
        if (err instanceof Refused && err.forGood) {
          note(s.runId, { sent: false, reason: 'refused', message: err.message });
          this.drop(s.runId);
          continue;
        }
        this.online = err instanceof Refused;
        note(s.runId, { sent: false, reason: 'offline', message: err instanceof Refused ? err.message : '' });
        break;
      }
    }
    return results;
  }

  private drop(runId: string): void {
    this.queue = this.queue.filter((q) => q.runId !== runId);
    this.saveQueue();
  }

  private saveQueue(): void {
    writeJson(QUEUE_KEY, this.queue);
  }

  private setTop(top: Entry[]): void {
    this.top = top;
    writeJson(WORLD_KEY, top);
  }
}

function newId(): string {
  // randomUUID needs https or localhost; playtesting from a phone over Wi-Fi is plain http.
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
