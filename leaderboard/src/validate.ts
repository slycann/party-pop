// Checks for leaderboard entries. Pure functions, shared by the server (the real check)
// and the game (instant feedback while typing initials).

export const BOARD_SIZE = 10;

/** Three-letter words we don't show on a public board. */
const BLOCKED = new Set([
  'ASS', 'AZZ', 'ANL', 'BJS', 'CNT', 'COC', 'COK', 'CUM', 'DIC', 'DIK', 'DIX', 'FAG', 'FAP', 'FCK', 'FKN', 'FKU', 'FUC',
  'FUK', 'FUQ', 'FUX', 'HOE', 'JIZ', 'KKK', 'KNT', 'KUM', 'KYS', 'NAZ', 'NGR', 'NIG', 'PIS', 'RPE', 'SEX', 'SHT', 'SLT',
  'SUC', 'SUK', 'TIT', 'TWT', 'VAG', 'WHR', 'WOP', 'XXX',
]);

export function normalizeInitials(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

/** Returns an error message, or null if the initials are fine. */
export function checkInitials(raw: unknown): string | null {
  const s = normalizeInitials(raw);
  if (!/^[A-Z]{3}$/.test(s)) return 'Use three letters, A to Z';
  if (BLOCKED.has(s)) return 'Please pick other initials';
  return null;
}

export interface Submission {
  /** Random id for this run, so sending it again after a lost reply doesn't add it twice. */
  runId: string;
  initials: string;
  score: number;
  popped: number;
  bestGroup: number;
  bestStreak: number;
  level: number;
  /** Seconds of actual play, not counting pauses. */
  seconds: number;
}

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/**
 * Checks a score sent by the game. It can't stop a determined cheater (the game runs on their
 * device), but it throws out anything the game couldn't actually produce. The limits are well above
 * what the simulated expert in scripts/balance.mjs reaches.
 */
export function checkSubmission(body: unknown): { ok: true; value: Submission } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Bad request' };
  const b = body as Record<string, unknown>;
  if (typeof b.runId !== 'string' || !/^[0-9a-f-]{16,40}$/i.test(b.runId)) return { ok: false, error: 'Bad run' };
  const bad = checkInitials(b.initials);
  if (bad) return { ok: false, error: bad };
  if (!isInt(b.score, 1, 100_000_000)) return { ok: false, error: 'Bad score' };
  if (!isInt(b.popped, 1, 1_000_000)) return { ok: false, error: 'Bad balloon count' };
  if (!isInt(b.bestGroup, 0, Math.min(b.popped, 150))) return { ok: false, error: 'Bad group' };
  if (!isInt(b.bestStreak, 0, b.popped)) return { ok: false, error: 'Bad streak' };
  if (!isInt(b.level, 1, 1000)) return { ok: false, error: 'Bad level' };
  if (typeof b.seconds !== 'number' || !(b.seconds > 0) || b.seconds > 86_400) return { ok: false, error: 'Bad time' };
  if (b.score > b.popped * 300 + 3000) return { ok: false, error: 'Score not possible' };
  // About 10 balloons a second fall at most, on top of the opening pile.
  if (b.popped > b.seconds * 12 + 80) return { ok: false, error: 'Too fast' };
  return {
    ok: true,
    value: {
      runId: b.runId.toLowerCase(),
      initials: normalizeInitials(b.initials),
      score: b.score,
      popped: b.popped,
      bestGroup: b.bestGroup,
      bestStreak: b.bestStreak,
      level: b.level,
      seconds: b.seconds,
    },
  };
}
