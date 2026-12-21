-- State quiz duel: D1 schema (low-write design)
-- Players are anonymous. Nothing here stores a name, phone or email.
--
-- Write budget: a game writes the database about 4 times in all (my count, index updates
-- included). A game's progress between answers lives in a sealed token on the phone, not in
-- the database; per-state and per-question totals are added up and written once a minute.

-- One row per question. cat is one of: gk, sports, science, maths, india, geography.
-- cidx is the question's position inside its category (0..n-1), used for random picks.
-- status: live | retired_high | retired_low | draft
CREATE TABLE IF NOT EXISTS questions (
  id        INTEGER PRIMARY KEY,
  cat       TEXT    NOT NULL,
  cidx      INTEGER NOT NULL,
  q         TEXT    NOT NULL,
  o         TEXT    NOT NULL,          -- JSON array of 4 short options
  a         INTEGER NOT NULL,          -- index of the correct option in o
  d         INTEGER NOT NULL DEFAULT 2,-- difficulty 1 easy, 2 medium, 3 hard
  status    TEXT    NOT NULL DEFAULT 'live',
  shown     INTEGER NOT NULL DEFAULT 0,
  correct   INTEGER NOT NULL DEFAULT 0,
  retired_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_questions_cat_cidx ON questions(cat, cidx);

-- Small values: category sizes, the stats job's cursor, the cached leaderboard.
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

-- A question set: 5 questions played by up to 10 players in a chain, then retired.
-- entries is a JSON array, one item per game on the set (about 120 bytes each).
-- status: open | full (10 finished games)
CREATE TABLE IF NOT EXISTS sets (
  id         TEXT PRIMARY KEY,
  qids       TEXT    NOT NULL,         -- JSON array of 5 question ids
  perms      TEXT    NOT NULL,         -- JSON array of 5 option orders, same for every player on the set
  status     TEXT    NOT NULL DEFAULT 'open',
  ready      INTEGER NOT NULL DEFAULT 0,  -- 1 once at least one game on it has finished
  n_done     INTEGER NOT NULL DEFAULT 0,
  entries    TEXT    NOT NULL DEFAULT '[]',
  version    INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL           -- last finished game (or creation)
);
-- The only secondary index: challenger lookup (open, ready, oldest first), the stats job and cleanup.
CREATE INDEX IF NOT EXISTS idx_sets_pick ON sets(status, ready, updated_at);

-- Per state totals, written only by the stats job.
CREATE TABLE IF NOT EXISTS state_stats (
  state      TEXT PRIMARY KEY,
  games      INTEGER NOT NULL DEFAULT 0,
  answers    INTEGER NOT NULL DEFAULT 0,
  correct    INTEGER NOT NULL DEFAULT 0,
  duels      INTEGER NOT NULL DEFAULT 0,
  duel_wins  INTEGER NOT NULL DEFAULT 0,
  duel_draws INTEGER NOT NULL DEFAULT 0
);

-- Device state lock (30 days). Written once per device. No personal data.
CREATE TABLE IF NOT EXISTS players (
  device       TEXT PRIMARY KEY,
  state        TEXT    NOT NULL,
  locked_until INTEGER NOT NULL
);

-- Question reports from the result screen.
CREATE TABLE IF NOT EXISTS reports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL,
  reason      TEXT    NOT NULL,
  created_at  INTEGER NOT NULL
);

-- games each sponsor was shown with, per day (India time); written once a minute by the stats job
CREATE TABLE IF NOT EXISTS sponsor_stats (
  day TEXT NOT NULL,
  sponsor TEXT NOT NULL,
  games INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0, -- Visit taps on the result screen, once per game
  PRIMARY KEY (day, sponsor)
);
