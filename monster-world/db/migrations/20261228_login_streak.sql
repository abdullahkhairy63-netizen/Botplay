-- Daily login streaks. Claims are unique per UTC day and rewards are stored with the claim.
CREATE TABLE IF NOT EXISTS login_streak (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_claim_day TEXT NOT NULL,
  current_streak INTEGER NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  best_streak INTEGER NOT NULL DEFAULT 0 CHECK (best_streak >= 0),
  total_claims INTEGER NOT NULL DEFAULT 0 CHECK (total_claims >= 0),
  updated_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS login_claims (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claim_day TEXT NOT NULL,
  streak_day INTEGER NOT NULL CHECK (streak_day > 0),
  gold_reward INTEGER NOT NULL DEFAULT 0 CHECK (gold_reward >= 0),
  gems_reward INTEGER NOT NULL DEFAULT 0 CHECK (gems_reward >= 0),
  evo_mat_reward INTEGER NOT NULL DEFAULT 0 CHECK (evo_mat_reward >= 0),
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, claim_day)
) WITHOUT ROWID;
