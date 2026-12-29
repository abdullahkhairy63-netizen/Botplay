-- MONSTER WORLD  ·  schema v0.1 (DRAFT for review)  ·  SQLite / Cloudflare D1
-- Conventions: ids are ULID/UUID TEXT; times are unix epoch SECONDS (server time only);
-- money-like columns use CHECK (>= 0) so an over-spend makes the whole D1 batch roll back.
-- Mutable rows carry `version` for optimistic concurrency.

-- (no PRAGMA here: D1 enforces foreign keys by default)

-- ───────────── ACCOUNTS ─────────────
CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  telegram_id   INTEGER NOT NULL UNIQUE,
  username      TEXT,
  display_name  TEXT NOT NULL,
  language      TEXT NOT NULL DEFAULT 'ar' CHECK (language IN ('ar','en')),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','restricted','suspended','banned')),
  island_level  INTEGER NOT NULL DEFAULT 1 CHECK (island_level BETWEEN 1 AND 100),
  xp            INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  wild_energy   INTEGER NOT NULL DEFAULT 30 CHECK (wild_energy >= 0),
  energy_ts     INTEGER NOT NULL,
  created_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL,
  version       INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_users_status ON users(status);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  expires_at  INTEGER NOT NULL,
  last_counter INTEGER NOT NULL DEFAULT 0,      -- replay protection
  device_hash TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id, expires_at);

CREATE TABLE referrals (
  referee_id  TEXT PRIMARY KEY REFERENCES users(id),   -- one referrer per player
  referrer_id TEXT NOT NULL REFERENCES users(id),
  rewarded    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  CHECK (referee_id <> referrer_id)
);

-- ───────────── RESOURCES + LEDGER ─────────────
-- types: gold, gems, essence (breeding), evo_mat, food_fruit, food_grain, food_root, food_spicy, food_fungus, food_rare, seed_<crop>
CREATE TABLE resources (
  user_id TEXT NOT NULL REFERENCES users(id),
  type    TEXT NOT NULL,
  amount  INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0),
  PRIMARY KEY (user_id, type)
) WITHOUT ROWID;

CREATE TABLE ledger (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       TEXT NOT NULL,
  type          TEXT NOT NULL,
  delta         INTEGER NOT NULL,
  reason        TEXT NOT NULL,         -- e.g. harvest, hatch_cost, battle_win, trade_fee
  ref_id        TEXT,
  created_at    INTEGER NOT NULL
);
CREATE INDEX idx_ledger_user ON ledger(user_id, created_at);
CREATE INDEX idx_ledger_reason ON ledger(reason, created_at);   -- economy report (faucets vs sinks)

CREATE TABLE idempotency_keys (
  key        TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  response   TEXT,                      -- stored JSON result, replayed on retry
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
) WITHOUT ROWID;
CREATE INDEX idx_idem_exp ON idempotency_keys(expires_at);

-- ───────────── GAME DATA (seeded from /data, versioned) ─────────────
CREATE TABLE species (
  id TEXT PRIMARY KEY, name_en TEXT NOT NULL, name_ar TEXT NOT NULL,
  element TEXT NOT NULL, element2 TEXT, rarity TEXT NOT NULL,
  role TEXT NOT NULL, base_hp INTEGER NOT NULL, base_atk INTEGER NOT NULL,
  base_def INTEGER NOT NULL, base_spd INTEGER NOT NULL,
  fav_food TEXT NOT NULL, dis_food TEXT NOT NULL, habitat TEXT NOT NULL,
  is_hybrid INTEGER NOT NULL DEFAULT 0, breedable INTEGER NOT NULL DEFAULT 1,
  data_version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE abilities (
  id TEXT PRIMARY KEY, name_en TEXT NOT NULL, name_ar TEXT NOT NULL, element TEXT,
  power INTEGER NOT NULL, cooldown INTEGER NOT NULL, effect TEXT          -- effect: JSON
);
CREATE TABLE species_abilities (
  species_id TEXT NOT NULL REFERENCES species(id), ability_id TEXT NOT NULL REFERENCES abilities(id),
  stage INTEGER NOT NULL, PRIMARY KEY (species_id, ability_id)
);
CREATE TABLE evolutions (
  species_id TEXT NOT NULL REFERENCES species(id), stage INTEGER NOT NULL,   -- stage being reached (2 or 3)
  name_en TEXT NOT NULL, name_ar TEXT NOT NULL, level_req INTEGER NOT NULL,
  evo_mat_cost INTEGER NOT NULL, condition TEXT,                              -- JSON: friendship, element affinity, item
  path TEXT NOT NULL DEFAULT 'default', PRIMARY KEY (species_id, stage, path)
);
CREATE TABLE hybrid_recipes (
  parent_a TEXT NOT NULL, parent_b TEXT NOT NULL, result_species TEXT NOT NULL REFERENCES species(id),
  chance_bp INTEGER NOT NULL DEFAULT 1500,                                    -- basis points
  PRIMARY KEY (parent_a, parent_b), CHECK (parent_a <= parent_b)              -- store sorted pair
);
CREATE TABLE egg_types (
  id TEXT PRIMARY KEY, name_en TEXT NOT NULL, name_ar TEXT NOT NULL,
  incubation_s INTEGER NOT NULL, price_gold INTEGER, price_gems INTEGER, purchasable INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE egg_odds (                                                       -- published in-game, same for everyone
  egg_type TEXT NOT NULL REFERENCES egg_types(id), rarity TEXT NOT NULL,
  chance_bp INTEGER NOT NULL CHECK (chance_bp BETWEEN 0 AND 10000),
  PRIMARY KEY (egg_type, rarity)
);
CREATE TABLE crops (
  id TEXT PRIMARY KEY, name_en TEXT NOT NULL, name_ar TEXT NOT NULL, food_type TEXT NOT NULL,
  seed_price INTEGER NOT NULL, grow_s INTEGER NOT NULL, yield INTEGER NOT NULL, farm_level_req INTEGER NOT NULL
);
CREATE TABLE regions (
  id TEXT PRIMARY KEY, name_en TEXT NOT NULL, name_ar TEXT NOT NULL, island_level_req INTEGER NOT NULL,
  guardian_species TEXT, boss_species TEXT
);
CREATE TABLE region_monsters (
  region_id TEXT NOT NULL REFERENCES regions(id), species_id TEXT NOT NULL REFERENCES species(id),
  tier_min INTEGER NOT NULL, tier_max INTEGER NOT NULL, weight INTEGER NOT NULL,
  PRIMARY KEY (region_id, species_id)
);
CREATE TABLE building_levels (
  building TEXT NOT NULL, level INTEGER NOT NULL, cost_gold INTEGER NOT NULL, cost_mat TEXT,
  duration_s INTEGER NOT NULL, island_level_req INTEGER NOT NULL, effect TEXT,
  PRIMARY KEY (building, level)
);
CREATE TABLE missions_def (
  id TEXT PRIMARY KEY, period TEXT NOT NULL CHECK (period IN ('daily','weekly','event','story')),
  kind TEXT NOT NULL, target INTEGER NOT NULL, reward TEXT NOT NULL
);

-- ───────────── MONSTERS, EGGS, BREEDING ─────────────
CREATE TABLE monsters (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL REFERENCES users(id),
  species_id  TEXT NOT NULL REFERENCES species(id),
  nickname    TEXT,
  level       INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 100),
  xp          INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  stage       INTEGER NOT NULL DEFAULT 1 CHECK (stage BETWEEN 1 AND 3),
  stars       INTEGER NOT NULL DEFAULT 0 CHECK (stars BETWEEN 0 AND 5),
  gene_vigor INTEGER NOT NULL CHECK (gene_vigor BETWEEN 0 AND 31),
  gene_might INTEGER NOT NULL CHECK (gene_might BETWEEN 0 AND 31),
  gene_guard INTEGER NOT NULL CHECK (gene_guard BETWEEN 0 AND 31),
  gene_swift INTEGER NOT NULL CHECK (gene_swift BETWEEN 0 AND 31),
  hp_cur      INTEGER,
  satiety     INTEGER NOT NULL DEFAULT 80 CHECK (satiety BETWEEN 0 AND 100),
  satiety_ts  INTEGER NOT NULL,                        -- lazy decay: computed from this timestamp
  condition   TEXT NOT NULL DEFAULT 'healthy' CHECK (condition IN ('healthy','tired','injured')),
  recover_until INTEGER,
  friendship  INTEGER NOT NULL DEFAULT 0,
  state       TEXT NOT NULL DEFAULT 'idle' CHECK (state IN ('idle','battle','expedition','breeding','listed','training','defender')),
  state_ref   TEXT,
  state_until INTEGER,                                 -- lock expiry (prevents stuck locks)
  parent_a    TEXT, parent_b TEXT, generation INTEGER NOT NULL DEFAULT 0,
  breed_count INTEGER NOT NULL DEFAULT 0 CHECK (breed_count <= 5),
  breed_ready_at INTEGER NOT NULL DEFAULT 0,
  origin      TEXT NOT NULL,                           -- egg type / trade / event
  created_at  INTEGER NOT NULL,
  version     INTEGER NOT NULL DEFAULT 1,
  phenotype_json TEXT
);
CREATE INDEX idx_monsters_owner ON monsters(owner_id, state);
CREATE INDEX idx_monsters_species ON monsters(owner_id, species_id);

CREATE TABLE monster_traits (
  monster_id TEXT NOT NULL REFERENCES monsters(id), trait TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('species','inherited','mutation')),
  PRIMARY KEY (monster_id, trait)
) WITHOUT ROWID;

CREATE TABLE eggs (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), egg_type TEXT NOT NULL REFERENCES egg_types(id),
  chosen_element TEXT, ready_at INTEGER NOT NULL, slot INTEGER NOT NULL,   -- hatchery slot; NOT NULL + unique index = capacity enforced inside the batch
  parent_a TEXT, parent_b TEXT,                        -- set when produced by breeding
  rarity_roll TEXT,                                    -- sealed at creation for breeding eggs
  hatched INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX idx_eggs_owner ON eggs(owner_id, hatched, ready_at);
CREATE UNIQUE INDEX uq_egg_slot ON eggs(owner_id, slot) WHERE hatched = 0;

CREATE TABLE hatch_log (                                -- append-only audit of every roll
  id INTEGER PRIMARY KEY AUTOINCREMENT, egg_id TEXT NOT NULL UNIQUE, owner_id TEXT NOT NULL,
  egg_type TEXT NOT NULL, seed TEXT NOT NULL, roll INTEGER NOT NULL, rarity TEXT NOT NULL,
  species_id TEXT NOT NULL, monster_id TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX idx_hatch_owner ON hatch_log(owner_id, created_at);

CREATE TABLE breeding_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, parent_a TEXT NOT NULL, parent_b TEXT NOT NULL,
  egg_id TEXT NOT NULL UNIQUE, seed TEXT NOT NULL, result_species TEXT, result_rarity TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX idx_breed_owner ON breeding_log(owner_id, created_at);

-- ───────────── FARM + ISLAND ─────────────
CREATE TABLE farm_plots (
  user_id TEXT NOT NULL REFERENCES users(id), slot INTEGER NOT NULL,
  crop_id TEXT REFERENCES crops(id), planted_at INTEGER, ready_at INTEGER,
  PRIMARY KEY (user_id, slot)
) WITHOUT ROWID;

CREATE TABLE buildings (
  user_id TEXT NOT NULL REFERENCES users(id), building TEXT NOT NULL, level INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, building)
) WITHOUT ROWID;

CREATE TABLE construction_jobs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), building TEXT NOT NULL,
  to_level INTEGER NOT NULL, ends_at INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_constr_user ON construction_jobs(user_id, done, ends_at);

CREATE TABLE decorations (user_id TEXT NOT NULL, item TEXT NOT NULL, x INTEGER, y INTEGER, PRIMARY KEY (user_id, item, x, y));

-- ───────────── EXPLORATION ─────────────
CREATE TABLE region_progress (
  user_id TEXT NOT NULL, region_id TEXT NOT NULL, progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  guardian_beaten INTEGER NOT NULL DEFAULT 0, claimed_milestones INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, region_id)
) WITHOUT ROWID;

CREATE TABLE expeditions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), region_id TEXT NOT NULL, tier TEXT NOT NULL,
  started_at INTEGER NOT NULL, ends_at INTEGER NOT NULL,
  sealed_loot TEXT NOT NULL,                           -- JSON rolled on the server at start
  success INTEGER NOT NULL, claimed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_exp_user ON expeditions(user_id, claimed, ends_at);
CREATE TABLE expedition_monsters (expedition_id TEXT NOT NULL REFERENCES expeditions(id), monster_id TEXT NOT NULL, PRIMARY KEY (expedition_id, monster_id));

-- ───────────── BATTLES ─────────────
CREATE TABLE battles (
  id TEXT PRIMARY KEY, mode TEXT NOT NULL CHECK (mode IN ('wild','arena','arena_3v3','pvp','territory','boss','clan_war','tournament')),
  attacker_id TEXT NOT NULL, defender_ref TEXT,         -- user id / clan id / wild spawn id
  seed TEXT NOT NULL, state TEXT NOT NULL,              -- JSON battle state (server only)
  turn INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','won','lost','draw','abandoned')),
  expires_at INTEGER NOT NULL, rewarded INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX idx_battles_att ON battles(attacker_id, created_at);
CREATE INDEX idx_battles_active ON battles(status, expires_at);
CREATE TABLE battle_turns (
  battle_id TEXT NOT NULL REFERENCES battles(id), n INTEGER NOT NULL, actor TEXT NOT NULL,
  action TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY (battle_id, n)
) WITHOUT ROWID;
CREATE TABLE pvp_ratings (user_id TEXT PRIMARY KEY REFERENCES users(id), rating INTEGER NOT NULL DEFAULT 1000, wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, season_id TEXT);
CREATE INDEX idx_pvp_rating ON pvp_ratings(season_id, rating DESC);
CREATE TABLE defense_teams (user_id TEXT NOT NULL, slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 3), monster_id TEXT NOT NULL, PRIMARY KEY (user_id, slot), UNIQUE (monster_id));

-- ───────────── PROGRESS + SOCIAL ─────────────
CREATE TABLE missions_progress (
  user_id TEXT NOT NULL, mission_id TEXT NOT NULL, period_key TEXT NOT NULL,   -- e.g. 2026-12-18 or 2026-W51
  progress INTEGER NOT NULL DEFAULT 0, claimed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, mission_id, period_key)
) WITHOUT ROWID;
CREATE TABLE achievements_progress (user_id TEXT NOT NULL, achievement_id TEXT NOT NULL, progress INTEGER NOT NULL DEFAULT 0, claimed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, achievement_id)) WITHOUT ROWID;
CREATE TABLE login_streaks (user_id TEXT PRIMARY KEY, day_index INTEGER NOT NULL DEFAULT 0, last_claim_day TEXT);
CREATE TABLE friends (user_low TEXT NOT NULL, user_high TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_low, user_high), CHECK (user_low < user_high)) WITHOUT ROWID;
CREATE TABLE friend_requests (from_id TEXT NOT NULL, to_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (from_id, to_id));
CREATE TABLE gifts (id INTEGER PRIMARY KEY AUTOINCREMENT, from_id TEXT NOT NULL, to_id TEXT NOT NULL, day TEXT NOT NULL, UNIQUE (from_id, to_id, day));
CREATE TABLE seasons (id TEXT PRIMARY KEY, kind TEXT NOT NULL, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL);
CREATE TABLE events (id TEXT PRIMARY KEY, name_en TEXT NOT NULL, name_ar TEXT NOT NULL, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, config TEXT);
CREATE TABLE leaderboards_cache (board TEXT NOT NULL, rank INTEGER NOT NULL, user_id TEXT NOT NULL, score INTEGER NOT NULL, refreshed_at INTEGER NOT NULL, PRIMARY KEY (board, rank)) WITHOUT ROWID;

-- ───────────── CLANS + WARS ─────────────
CREATE TABLE clans (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, tag TEXT NOT NULL UNIQUE COLLATE NOCASE,
  logo TEXT NOT NULL, description TEXT, level INTEGER NOT NULL DEFAULT 1, xp INTEGER NOT NULL DEFAULT 0,
  leader_id TEXT NOT NULL, invite_code TEXT UNIQUE, created_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE clan_members (
  clan_id TEXT NOT NULL REFERENCES clans(id), user_id TEXT NOT NULL UNIQUE REFERENCES users(id),  -- one clan per player
  rank TEXT NOT NULL CHECK (rank IN ('leader','co_leader','elder','member')), joined_at INTEGER NOT NULL,
  contribution INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (clan_id, user_id)
);
CREATE INDEX idx_cm_clan ON clan_members(clan_id, rank);
CREATE TABLE clan_permissions (clan_id TEXT NOT NULL, rank TEXT NOT NULL, permission TEXT NOT NULL, PRIMARY KEY (clan_id, rank, permission)) WITHOUT ROWID;
CREATE TABLE clan_treasury (clan_id TEXT NOT NULL, type TEXT NOT NULL, amount INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0), PRIMARY KEY (clan_id, type)) WITHOUT ROWID;
CREATE TABLE clan_monsters (                            -- clan-OWNED defenders; never personal monsters
  id TEXT PRIMARY KEY, clan_id TEXT NOT NULL REFERENCES clans(id), species_id TEXT NOT NULL REFERENCES species(id),
  level INTEGER NOT NULL DEFAULT 1, xp INTEGER NOT NULL DEFAULT 0, stage INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
);
CREATE TABLE clan_defenders (clan_id TEXT NOT NULL, slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 3), clan_monster_id TEXT NOT NULL UNIQUE, PRIMARY KEY (clan_id, slot));
CREATE TABLE clan_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, clan_id TEXT NOT NULL, user_id TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX idx_cmsg ON clan_messages(clan_id, id DESC);
CREATE TABLE clan_treasury_log (id INTEGER PRIMARY KEY AUTOINCREMENT, clan_id TEXT NOT NULL, user_id TEXT NOT NULL, type TEXT NOT NULL, delta INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE clan_wars (id TEXT PRIMARY KEY, season_id TEXT NOT NULL, clan_a TEXT NOT NULL, clan_b TEXT NOT NULL, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, score_a INTEGER NOT NULL DEFAULT 0, score_b INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'scheduled');
CREATE TABLE war_rosters (war_id TEXT NOT NULL, clan_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (war_id, user_id));
CREATE TABLE war_attacks (id TEXT PRIMARY KEY, war_id TEXT NOT NULL, attacker_id TEXT NOT NULL, attempt INTEGER NOT NULL CHECK (attempt IN (1,2)), battle_id TEXT NOT NULL, stars INTEGER NOT NULL DEFAULT 0, UNIQUE (war_id, attacker_id, attempt));

-- ───────────── MARKET + TRADE ─────────────
CREATE TABLE market_listings (
  id TEXT PRIMARY KEY, seller_id TEXT NOT NULL REFERENCES users(id), item_type TEXT NOT NULL CHECK (item_type IN ('resource','egg','monster')),
  item_ref TEXT NOT NULL, quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0), price_gold INTEGER NOT NULL CHECK (price_gold > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','sold','cancelled','expired')),
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, buyer_id TEXT, sold_at INTEGER
);
CREATE UNIQUE INDEX uq_active_listing ON market_listings(item_ref) WHERE status = 'active' AND item_type <> 'resource';
CREATE INDEX idx_market_browse ON market_listings(status, item_type, price_gold);
CREATE TABLE trades (id TEXT PRIMARY KEY, user_a TEXT NOT NULL, user_b TEXT NOT NULL, status TEXT NOT NULL, confirm_a INTEGER NOT NULL DEFAULT 0, confirm_b INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
CREATE TABLE trade_items (trade_id TEXT NOT NULL, owner_id TEXT NOT NULL, item_type TEXT NOT NULL, item_ref TEXT NOT NULL, quantity INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (trade_id, item_type, item_ref));
CREATE TABLE transactions (id TEXT PRIMARY KEY, kind TEXT NOT NULL, buyer_id TEXT, seller_id TEXT, item_type TEXT, item_ref TEXT, price_gold INTEGER, fee_gold INTEGER, created_at INTEGER NOT NULL);
CREATE INDEX idx_tx_user ON transactions(buyer_id, created_at);

-- ───────────── SAFETY + OPS ─────────────
CREATE TABLE security_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, type TEXT NOT NULL, severity INTEGER NOT NULL CHECK (severity BETWEEN 1 AND 5), data TEXT, created_at INTEGER NOT NULL);
CREATE INDEX idx_sec_user ON security_events(user_id, created_at);
CREATE INDEX idx_sec_sev ON security_events(severity, created_at);
CREATE TABLE moderation_actions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, action TEXT NOT NULL CHECK (action IN ('warning','reward_freeze','restriction','suspension','ban','lifted')), reason_category TEXT NOT NULL, reviewer TEXT, expires_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE appeals (id INTEGER PRIMARY KEY AUTOINCREMENT, action_id INTEGER NOT NULL REFERENCES moderation_actions(id), message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL);
CREATE TABLE rate_limit_counters (bucket TEXT NOT NULL, window_start INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (bucket, window_start)) WITHOUT ROWID;
CREATE TABLE notifications_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT, send_after INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0);
CREATE INDEX idx_notif_due ON notifications_queue(sent, send_after);
CREATE TABLE activity_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, action TEXT NOT NULL, ref_id TEXT, created_at INTEGER NOT NULL);
CREATE INDEX idx_activity_user ON activity_log(user_id, created_at);

-- ───────────── v0.2 additions (Phase 3 slice) ─────────────
ALTER TABLE monsters ADD COLUMN collect_ts INTEGER NOT NULL DEFAULT 0;      -- habitat income: last collection time
CREATE TABLE monster_locks (monster_id TEXT PRIMARY KEY, ref TEXT NOT NULL, expires_at INTEGER NOT NULL);  -- PK = a monster can't be in 2 battles
CREATE TABLE battle_rewards (battle_id TEXT PRIMARY KEY);                                                  -- PK = rewards paid once

-- ───────────── v0.3 additions (Milestones 1-3 slice) ─────────────
ALTER TABLE monsters ADD COLUMN personality TEXT NOT NULL DEFAULT 'playful';
ALTER TABLE monsters ADD COLUMN happiness INTEGER NOT NULL DEFAULT 0 CHECK (happiness BETWEEN 0 AND 100);
ALTER TABLE monsters ADD COLUMN happy_ts INTEGER NOT NULL DEFAULT 0;
CREATE TABLE pet_log (monster_id TEXT NOT NULL, bucket INTEGER NOT NULL, PRIMARY KEY (monster_id, bucket)) WITHOUT ROWID;  -- 1 play per monster per clock hour
CREATE TABLE placements (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('building','decor')), ref TEXT NOT NULL,
  x INTEGER NOT NULL, y INTEGER NOT NULL, w INTEGER NOT NULL, h INTEGER NOT NULL, rot INTEGER NOT NULL DEFAULT 0);
CREATE INDEX idx_place_user ON placements(user_id);
CREATE TABLE island_cells (user_id TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, obj_id TEXT NOT NULL, PRIMARY KEY (user_id, x, y)) WITHOUT ROWID; -- PK = no overlaps, enforced in the batch
ALTER TABLE construction_jobs ADD COLUMN slot INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX uq_builder_slot ON construction_jobs(user_id, slot) WHERE done = 0;
CREATE UNIQUE INDEX uq_one_upgrade ON construction_jobs(user_id, building) WHERE done = 0;

-- ───────────── v0.4 additions (Milestone 3 slice: breeding, evolution, ascension, training) ─────────────
ALTER TABLE monsters ADD COLUMN path TEXT NOT NULL DEFAULT 'default';
ALTER TABLE monsters ADD COLUMN hue INTEGER NOT NULL DEFAULT 0 CHECK (hue BETWEEN -30 AND 30);   -- inherited visual tint (client: SVG hue-rotate)
ALTER TABLE monsters ADD COLUMN shiny INTEGER NOT NULL DEFAULT 0;
ALTER TABLE eggs ADD COLUMN sealed TEXT;                                                          -- bred eggs: outcome rolled and sealed at breeding time
CREATE TABLE breed_guard (monster_id TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (monster_id, n)) WITHOUT ROWID;     -- PK = cooldown cannot be bypassed by parallel requests
CREATE TABLE evolution_log (monster_id TEXT NOT NULL, stage INTEGER NOT NULL, path TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (monster_id, stage)) WITHOUT ROWID;
CREATE TABLE ascend_log (monster_id TEXT NOT NULL, star INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (monster_id, star)) WITHOUT ROWID;
CREATE TABLE evolution_collection (user_id TEXT NOT NULL, species_id TEXT NOT NULL, stage INTEGER NOT NULL, path TEXT NOT NULL, PRIMARY KEY (user_id, species_id, stage, path)) WITHOUT ROWID;
CREATE TABLE claims (kind TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (kind, id)) WITHOUT ROWID;                       -- generic "claim once" guard
CREATE TABLE training_jobs (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, monster_id TEXT NOT NULL, element TEXT, slot INTEGER NOT NULL, ends_at INTEGER NOT NULL, xp INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX uq_train_slot ON training_jobs(user_id, slot) WHERE done = 0;
CREATE TABLE training_daily (monster_id TEXT NOT NULL, day INTEGER NOT NULL, xp INTEGER NOT NULL CHECK (xp BETWEEN 0 AND 300), PRIMARY KEY (monster_id, day)) WITHOUT ROWID;
CREATE TABLE monster_affinity (monster_id TEXT NOT NULL, element TEXT NOT NULL, points INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (monster_id, element)) WITHOUT ROWID;


-- Monthly Arena seasons. All-time medals remain in resources; seasonal points reset by UTC month key.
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


-- Procedural world expeditions. A player may run one expedition at a time; claims are one-shot.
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
