import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkInitials, checkSubmission } from '../../leaderboard/src/validate';
import type { Stats } from '../../src/game/party';

const ok = { runId: '0123456789abcdef', initials: 'abc', score: 6860, popped: 289, bestGroup: 15, bestStreak: 6, level: 6, seconds: 144.2 };

describe('server checks', () => {
  it('initials are exactly three letters and not on the blocked list', () => {
    expect(checkInitials(' Zed ')).toBeNull();
    for (const bad of ['AB', 'ABCD', 'A1C', 'ÅBC', 42, undefined]) expect(checkInitials(bad)).not.toBeNull();
    expect(checkInitials('ass')).toBe('Please pick other initials');
  });
  it('accepts a real game and cleans up the initials', () => {
    expect(checkSubmission(ok)).toEqual({ ok: true, value: { ...ok, initials: 'ABC' } });
  });
  it('refuses scores the game could not produce', () => {
    for (const bad of [{ score: 0 }, { score: 1.5 }, { score: '9' }, { score: 200_000 }, { popped: 9000 }, { bestGroup: 290 }, { bestStreak: 300 }, { seconds: 0 }, { level: 0 }, { runId: 'x' }, { runId: undefined }])
      expect(checkSubmission({ ...ok, ...bad }).ok, JSON.stringify(bad)).toBe(false);
    expect(checkSubmission(null).ok).toBe(false);
  });
});

describe('playing offline', () => {
  const stats = (score: number): Stats => ({ score, level: 2, popped: 100, bestGroup: 6, bestStreak: 4, seconds: 60 });
  let store: Map<string, string>;
  let server: { online: boolean; status: number; saved: Map<string, number>; loseReply: boolean };

  beforeEach(() => {
    store = new Map();
    server = { online: true, status: 0, saved: new Map(), loseReply: false };
    vi.resetModules();
    vi.stubEnv('VITE_LEADERBOARD_PORT', '1');
    vi.stubGlobal('location', { hostname: 'localhost' });
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      if (!server.online) throw new TypeError('offline');
      if (server.status) return new Response('{"error":"no"}', { status: server.status });
      if (init?.method === 'POST') {
        const s = JSON.parse(String(init.body)) as { runId: string; score: number };
        server.saved.set(s.runId, s.score);
        if (server.loseReply) throw new TypeError('connection dropped');
      }
      const top = [...server.saved.values()].sort((a, b) => b - a).map((score, id) => ({ id, initials: 'AAA', score, popped: 1, level: 1 }));
      return new Response(JSON.stringify({ id: 1, rank: 1, top }));
    });
  });
  const open = async () => new (await import('../../src/leaderboard')).Leaderboard();

  it('keeps the score, shows it as waiting, and sends it after a restart', async () => {
    server.online = false;
    const board = await open();
    const { world } = await board.add('ABC', stats(500));
    expect(world?.sent).toBe(false);
    expect(board.world()).toMatchObject([{ initials: 'ABC', score: 500, unsent: true }]);
    expect(board.thisDevice()).toHaveLength(1);

    server.online = true;
    const later = await open(); // the game was closed and opened again
    await later.refresh();
    expect(later.unsent).toBe(0);
    expect([...server.saved.values()]).toEqual([500]);
    expect(later.world()?.[0].unsent).toBeUndefined();
  });

  it('says when a waiting score finally goes out', async () => {
    server.online = false;
    const board = await open();
    const told: unknown[] = [];
    board.onResult = (runId, r) => told.push([runId, r.sent]);
    const { runId } = await board.add('ABC', stats(500));
    server.online = true;
    await board.refresh();
    expect(told).toEqual([[runId, false], [runId, true]]);
  });

  it('a lost reply does not add the score twice', async () => {
    const board = await open();
    server.loseReply = true;
    await board.add('ABC', stats(700));
    expect(board.unsent).toBe(1);
    server.loseReply = false;
    await board.refresh();
    expect(board.unsent).toBe(0);
    expect(server.saved.size).toBe(1);
  });

  it('keeps waiting when the server is busy, and gives up when the score is refused', async () => {
    const board = await open();
    server.status = 429;
    await board.add('ABC', stats(300));
    expect(board.unsent).toBe(1);
    server.status = 400;
    await board.refresh();
    expect(board.unsent).toBe(0);
  });

  it('remembers the last world board for offline', async () => {
    const board = await open();
    await board.add('ABC', stats(900));
    server.online = false;
    const later = await open();
    await later.refresh();
    expect(later.world()?.[0].score).toBe(900);
    expect(later.online).toBe(false);
  });

  it('asks for initials only when a board would take the score', async () => {
    const board = await open();
    expect(board.qualifies(0)).toBe(false);
    for (let i = 1; i <= 10; i++) await board.add('ABC', stats(i * 100));
    expect(board.qualifies(50)).toBe(false);
    expect(board.qualifies(5000)).toBe(true);
  });
});
