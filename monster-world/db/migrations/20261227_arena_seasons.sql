-- Monthly Arena seasons; permanent Arena medals remain in resources.
CREATE TABLE IF NOT EXISTS arena_season_scores (
  season_key TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (season_key, user_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_arena_season_rank ON arena_season_scores(season_key, points DESC, updated_at);

CREATE TABLE IF NOT EXISTS arena_season_claims (
  season_key TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rank INTEGER NOT NULL CHECK (rank BETWEEN 1 AND 3),
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (season_key, user_id)
) WITHOUT ROWID;
