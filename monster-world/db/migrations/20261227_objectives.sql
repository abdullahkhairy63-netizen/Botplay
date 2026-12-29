-- Daily/weekly missions and lifetime achievements.
CREATE TABLE IF NOT EXISTS player_objectives (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  objective_type TEXT NOT NULL CHECK (objective_type IN ('daily','weekly','achievement')),
  period_key TEXT NOT NULL,
  objective_id TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0),
  target INTEGER NOT NULL CHECK (target > 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, objective_type, period_key, objective_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_objectives_period ON player_objectives(user_id, objective_type, period_key);
CREATE TABLE IF NOT EXISTS objective_claims (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  objective_type TEXT NOT NULL CHECK (objective_type IN ('daily','weekly','achievement')),
  period_key TEXT NOT NULL,
  objective_id TEXT NOT NULL,
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, objective_type, period_key, objective_id)
) WITHOUT ROWID;
