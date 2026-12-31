-- Party Pop global leaderboard. Same shape as Color Trail's, with this game's own numbers.
-- Applied with `npm run db:migrate:local` (for `wrangler dev`) or `npm run db:migrate:remote` (the live database).
CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- Made up by the game for each run, so a score that is sent twice (bad connection) is only saved once.
  run_id TEXT NOT NULL UNIQUE,
  initials TEXT NOT NULL CHECK (length(initials) = 3),
  score INTEGER NOT NULL CHECK (score > 0),
  popped INTEGER NOT NULL,
  best_group INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 1,
  seconds REAL NOT NULL DEFAULT 0,
  -- Hash of the sender's IP plus the day, only for rate limiting. Not reversible to an IP.
  sender TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS scores_by_score ON scores (score DESC, id ASC);
CREATE INDEX IF NOT EXISTS scores_by_sender ON scores (sender, created_at);
