/**
 * Fase 1: só as tabelas que a Fase 1 usa. As próximas fases entram em 0002, 0003...
 * Convenções: ids TEXT (UUIDv7), datas TEXT ISO-8601 UTC, XP/AP INTEGER.
 * Migração aplicada nunca é editada: corrige-se com uma nova.
 */
export const m0001_init = `
CREATE TABLE player (
  id                   TEXT PRIMARY KEY,
  name                 TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  time_zone            TEXT NOT NULL,
  day_boundary_minutes INTEGER NOT NULL CHECK (day_boundary_minutes BETWEEN 0 AND 1439),
  rank                 TEXT NOT NULL DEFAULT 'E' CHECK (rank IN ('E','D','C','B','A','S')),
  created_at           TEXT NOT NULL,
  awakened_at          TEXT
);

CREATE TABLE player_progression (
  player_id  TEXT PRIMARY KEY REFERENCES player(id),
  total_xp   INTEGER NOT NULL DEFAULT 0 CHECK (total_xp >= 0),
  ap_balance INTEGER NOT NULL DEFAULT 0 CHECK (ap_balance >= 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE player_stats (
  player_id TEXT NOT NULL REFERENCES player(id),
  attribute TEXT NOT NULL CHECK (attribute IN ('STR','INT','VIT','DISC','FOCUS','SOC')),
  value     INTEGER NOT NULL DEFAULT 0 CHECK (value >= 0),
  PRIMARY KEY (player_id, attribute)
);

-- Livro-razão. Nunca é alterado nem apagado.
CREATE TABLE progression_events (
  id              TEXT PRIMARY KEY,
  player_id       TEXT NOT NULL REFERENCES player(id),
  type            TEXT NOT NULL CHECK (type IN ('xp_granted','ap_granted','ap_spent','attr_granted')),
  amount          INTEGER NOT NULL CHECK (amount >= 0),
  attribute       TEXT CHECK (attribute IS NULL OR attribute IN ('STR','INT','VIT','DISC','FOCUS','SOC')),
  source_type     TEXT NOT NULL,
  source_id       TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  occurred_at     TEXT NOT NULL,
  game_day        TEXT NOT NULL,
  hlc             TEXT NOT NULL,
  device_id       TEXT NOT NULL,
  rule_version    INTEGER NOT NULL
);
CREATE INDEX ix_events_player_day ON progression_events(player_id, game_day);
CREATE INDEX ix_events_player_hlc ON progression_events(player_id, hlc);

CREATE TRIGGER progression_events_no_update BEFORE UPDATE ON progression_events
BEGIN SELECT RAISE(ABORT, 'progression_events is immutable'); END;
CREATE TRIGGER progression_events_no_delete BEFORE DELETE ON progression_events
BEGIN SELECT RAISE(ABORT, 'progression_events is immutable'); END;

CREATE TABLE quests (
  id                  TEXT PRIMARY KEY,
  player_id           TEXT NOT NULL REFERENCES player(id),
  kind                TEXT NOT NULL CHECK (kind IN ('main','side','habit','special','emergency','recovery')),
  title               TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  description         TEXT NOT NULL DEFAULT '',
  category            TEXT NOT NULL DEFAULT 'geral',
  attribute           TEXT NOT NULL CHECK (attribute IN ('STR','INT','VIT','DISC','FOCUS','SOC')),
  secondary_attribute TEXT CHECK (secondary_attribute IS NULL OR secondary_attribute IN ('STR','INT','VIT','DISC','FOCUS','SOC')),
  difficulty          TEXT NOT NULL CHECK (difficulty IN ('trivial','easy','medium','hard','extreme')),
  est_minutes         INTEGER CHECK (est_minutes IS NULL OR est_minutes > 0),
  due_at              TEXT,
  priority            INTEGER NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3),
  status              TEXT NOT NULL CHECK (status IN ('available','in_progress','completed','failed','expired','recovery_required')),
  mandatory           INTEGER NOT NULL DEFAULT 0 CHECK (mandatory IN (0,1)),
  origin              TEXT NOT NULL CHECK (origin IN ('user','system','ai')),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  started_at          TEXT,
  completed_at        TEXT,
  deleted_at          TEXT
);
CREATE INDEX ix_quests_player_status ON quests(player_id, status, due_at);

CREATE TABLE quest_steps (
  id       TEXT PRIMARY KEY,
  quest_id TEXT NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
  ord      INTEGER NOT NULL,
  title    TEXT NOT NULL,
  done_at  TEXT,
  UNIQUE (quest_id, ord)
);

CREATE TABLE quest_history (
  id          TEXT PRIMARY KEY,
  quest_id    TEXT NOT NULL REFERENCES quests(id),
  from_status TEXT,
  to_status   TEXT NOT NULL,
  at          TEXT NOT NULL,
  reason      TEXT
);
CREATE INDEX ix_history_quest ON quest_history(quest_id, at);

CREATE TABLE notifications (
  id         TEXT PRIMARY KEY,
  player_id  TEXT NOT NULL REFERENCES player(id),
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at    TEXT
);
CREATE INDEX ix_notifications_player ON notifications(player_id, created_at);

-- Histórico imutável de promoções, com as evidências do momento.
CREATE TABLE rank_promotions (
  id                     TEXT PRIMARY KEY,
  player_id              TEXT NOT NULL REFERENCES player(id),
  from_rank              TEXT NOT NULL,
  to_rank                TEXT NOT NULL,
  level_at               INTEGER NOT NULL,
  evidence_snapshot_json TEXT NOT NULL,
  promoted_at            TEXT NOT NULL,
  UNIQUE (player_id, to_rank)
);
CREATE TRIGGER rank_promotions_no_update BEFORE UPDATE ON rank_promotions
BEGIN SELECT RAISE(ABORT, 'rank_promotions is immutable'); END;
CREATE TRIGGER rank_promotions_no_delete BEFORE DELETE ON rank_promotions
BEGIN SELECT RAISE(ABORT, 'rank_promotions is immutable'); END;
`;
