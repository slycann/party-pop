// Party Pop's leaderboard server: a tiny Cloudflare Worker in front of a D1 (SQLite) database.
//
//   GET  /scores?limit=10   top scores, best first
//   POST /scores   { runId, initials, score, popped, bestGroup, bestStreak, level, seconds } -> { id, rank, top }

import { BOARD_SIZE, checkSubmission } from './validate';

export interface Env {
  DB: D1Database;
  /** Addresses the game may run from, separated by spaces. */
  ALLOWED_ORIGINS: string;
}

/** Most new entries one sender can post in 10 minutes. Room for a few saved up while offline. */
const RATE_LIMIT = 12;

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.local|[\w-]+\.[\w-]+\.ts\.net|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;

interface Row {
  id: number;
  initials: string;
  score: number;
  popped: number;
  level: number;
  created_at: string;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('Origin') ?? '';
    const fromGame = env.ALLOWED_ORIGINS.split(/\s+/).includes(origin) || LOCAL_ORIGIN.test(origin);
    const cors: Record<string, string> = fromGame ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors } });

    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' },
      });
    }
    const url = new URL(req.url);
    if (url.pathname !== '/scores') return json({ error: 'Not found' }, 404);
    try {
      if (req.method === 'GET') {
        const limit = Math.max(1, Math.min(50, Math.floor(Number(url.searchParams.get('limit'))) || BOARD_SIZE));
        return json({ top: await top(env, limit) });
      }
      if (req.method === 'POST') return json(...(await post(req, env)));
      return json({ error: 'Method not allowed' }, 405);
    } catch (err) {
      console.error(err);
      return json({ error: 'Server error' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

async function top(env: Env, limit: number) {
  const { results } = await env.DB.prepare('SELECT id, initials, score, popped, level, created_at FROM scores ORDER BY score DESC, id ASC LIMIT ?').bind(limit).all<Row>();
  return results.map((r) => ({ id: r.id, initials: r.initials, score: r.score, popped: r.popped, level: r.level, date: r.created_at }));
}

async function post(req: Request, env: Env): Promise<[unknown, number]> {
  const text = await req.text();
  if (text.length > 1000) return [{ error: 'Too big' }, 413];
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return [{ error: 'Bad request' }, 400];
  }
  const check = checkSubmission(body);
  if (!check.ok) return [{ error: check.error }, 400];
  const s = check.value;

  // Sent before, but the reply got lost: answer as if it were new, and don't count it again.
  let saved = await env.DB.prepare('SELECT id, score FROM scores WHERE run_id = ?').bind(s.runId).first<{ id: number; score: number }>();
  const isNew = !saved;
  if (!saved) {
    const sender = await senderId(req);
    const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM scores WHERE sender = ? AND created_at > datetime('now', '-10 minutes')").bind(sender).first<{ n: number }>();
    if ((recent?.n ?? 0) >= RATE_LIMIT) return [{ error: 'Too many scores. Try again in a few minutes.' }, 429];
    await env.DB.prepare(
      'INSERT INTO scores (run_id, initials, score, popped, best_group, best_streak, level, seconds, sender) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (run_id) DO NOTHING',
    )
      .bind(s.runId, s.initials, s.score, s.popped, s.bestGroup, s.bestStreak, s.level, s.seconds, sender)
      .run();
    saved = await env.DB.prepare('SELECT id, score FROM scores WHERE run_id = ?').bind(s.runId).first<{ id: number; score: number }>();
    if (!saved) throw new Error('Score was not saved');
  }
  // Rank: everyone with a higher score, plus equal scores posted earlier.
  const ahead = await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE score > ? OR (score = ? AND id < ?)').bind(saved.score, saved.score, saved.id).first<{ n: number }>();
  return [{ id: saved.id, rank: (ahead?.n ?? 0) + 1, top: await top(env, BOARD_SIZE) }, isNew ? 201 : 200];
}

/** A one-way hash of the sender's IP and today's date: enough to rate-limit, not enough to identify anyone. */
async function senderId(req: Request): Promise<string> {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
  const day = new Date().toISOString().slice(0, 10);
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`party-pop|${day}|${ip}`));
  return [...new Uint8Array(bytes)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
