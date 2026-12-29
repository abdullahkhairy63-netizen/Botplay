-- Procedural world expeditions. One active expedition per player; rewards claimed once.
CREATE TABLE IF NOT EXISTS exploration_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  monster_id TEXT NOT NULL REFERENCES monsters(id),
  world_index INTEGER NOT NULL CHECK (world_index BETWEEN 0 AND 4294967295),
  zone_id TEXT NOT NULL,
  seed TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','claimed','cancelled')),
  started_at INTEGER NOT NULL,
  ready_at INTEGER NOT NULL,
  claimed_at INTEGER,
  result_json TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_exploration_active_user ON exploration_runs(user_id) WHERE status='active';
CREATE INDEX IF NOT EXISTS idx_exploration_history ON exploration_runs(user_id,started_at DESC);
CREATE TABLE IF NOT EXISTS exploration_claims (
  run_id TEXT PRIMARY KEY REFERENCES exploration_runs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claimed_at INTEGER NOT NULL
) WITHOUT ROWID;
