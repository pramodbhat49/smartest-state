-- All-time head-to-head between two states. One row per pair, a < b (state codes in
-- alphabetical order). Written only by the stats job, once a minute, from finished duels.
CREATE TABLE IF NOT EXISTS state_h2h (
  a      TEXT    NOT NULL,
  b      TEXT    NOT NULL,
  a_wins INTEGER NOT NULL DEFAULT 0,
  b_wins INTEGER NOT NULL DEFAULT 0,
  draws  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (a, b)
);
