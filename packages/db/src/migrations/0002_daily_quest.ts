/**
 * Fase 2: Treinamento Hunter (Daily Quest), metas progressivas,
 * penalidades e avaliação semanal.
 */
export const m0002_daily_quest = `
ALTER TABLE player ADD COLUMN sleep_minutes INTEGER NOT NULL DEFAULT 1380 CHECK (sleep_minutes BETWEEN 0 AND 1439);
ALTER TABLE player ADD COLUMN training_setup_at TEXT;

-- Uma Daily e no máximo uma Penalty Quest por dia do jogo.
CREATE TABLE daily_quests (
  id            TEXT PRIMARY KEY,
  player_id     TEXT NOT NULL REFERENCES player(id),
  game_day      TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('daily','penalty')),
  title         TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('active','completed','failed','excused')),
  penalizable   INTEGER NOT NULL CHECK (penalizable IN (0,1)),
  deadline_at   TEXT NOT NULL,
  items_json    TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  completed_at  TEXT,
  excuse_reason TEXT,
  penalty_id    TEXT,
  UNIQUE (player_id, game_day, kind)
);
CREATE INDEX ix_daily_status ON daily_quests(player_id, status);

CREATE TABLE activity_levels (
  player_id  TEXT NOT NULL REFERENCES player(id),
  code       TEXT NOT NULL,
  target     REAL NOT NULL CHECK (target > 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (player_id, code)
);

CREATE TABLE penalties (
  id                TEXT PRIMARY KEY,
  player_id         TEXT NOT NULL REFERENCES player(id),
  level             INTEGER NOT NULL CHECK (level BETWEEN 1 AND 3),
  reason            TEXT NOT NULL,
  source_daily_id   TEXT NOT NULL REFERENCES daily_quests(id),
  started_at        TEXT NOT NULL,
  block_ends_at     TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('active','resolved','expired')),
  resolved_at       TEXT,
  penalty_quest_id  TEXT,
  ap_lost           INTEGER NOT NULL DEFAULT 0 CHECK (ap_lost >= 0)
);
-- Nunca duas penalidades ativas ao mesmo tempo (regra anti-espiral no próprio banco).
CREATE UNIQUE INDEX ux_one_active_penalty ON penalties(player_id) WHERE status = 'active';
CREATE INDEX ix_penalties_started ON penalties(player_id, started_at);

CREATE TABLE weekly_evaluations (
  id                 TEXT PRIMARY KEY,
  player_id          TEXT NOT NULL REFERENCES player(id),
  week_start         TEXT NOT NULL,
  completed          INTEGER NOT NULL,
  excused            INTEGER NOT NULL,
  failed             INTEGER NOT NULL,
  verdict            TEXT NOT NULL CHECK (verdict IN ('up','hold','down')),
  levels_before_json TEXT NOT NULL,
  levels_after_json  TEXT NOT NULL,
  at                 TEXT NOT NULL,
  UNIQUE (player_id, week_start)
);
`;
