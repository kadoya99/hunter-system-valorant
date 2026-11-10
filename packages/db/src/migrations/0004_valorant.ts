/**
 * Valorant Edition. As migrações 0001–0003 do Hunter System original ficam
 * intactas; esta reconstrói as tabelas que tinham a lista antiga de
 * atributos no CHECK (STR, INT...) e cria as tabelas novas.
 *
 * Este app usa outro identificador (com.hunter.valorant), então nunca abre
 * o banco do Hunter System original. Em banco novo as tabelas reconstruídas
 * estão vazias; linhas com atributo antigo não são copiadas (não existem aqui).
 */
const ATTRS = "'FLICK','TRACK','MOVE','REACT','XHAIR','PERC','SENSE','UTIL','TEAM','MIND'";

export const m0004_valorant = `
ALTER TABLE player ADD COLUMN radiant INTEGER NOT NULL DEFAULT 0 CHECK (radiant IN (0,1));
ALTER TABLE player ADD COLUMN valorant_elo TEXT NOT NULL DEFAULT '';

-- player_stats: atributos novos, teto 100 e treino acumulado.
CREATE TABLE player_stats_v (
  player_id  TEXT NOT NULL REFERENCES player(id),
  attribute  TEXT NOT NULL CHECK (attribute IN (${ATTRS})),
  value      INTEGER NOT NULL DEFAULT 0 CHECK (value BETWEEN 0 AND 100),
  train_pool INTEGER NOT NULL DEFAULT 0 CHECK (train_pool >= 0),
  PRIMARY KEY (player_id, attribute)
);
INSERT INTO player_stats_v (player_id, attribute, value)
  SELECT player_id, attribute, value FROM player_stats WHERE attribute IN (${ATTRS});
DROP TABLE player_stats;
ALTER TABLE player_stats_v RENAME TO player_stats;

-- progression_events: tipos novos (treino), origens novas e motivo.
CREATE TABLE progression_events_v (
  id              TEXT PRIMARY KEY,
  player_id       TEXT NOT NULL REFERENCES player(id),
  type            TEXT NOT NULL CHECK (type IN ('xp_granted','ap_granted','ap_spent','attr_granted','train_granted','train_spent')),
  amount          INTEGER NOT NULL CHECK (amount >= 0),
  attribute       TEXT CHECK (attribute IS NULL OR attribute IN (${ATTRS})),
  source_type     TEXT NOT NULL,
  source_id       TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  occurred_at     TEXT NOT NULL,
  game_day        TEXT NOT NULL,
  hlc             TEXT NOT NULL,
  device_id       TEXT NOT NULL,
  rule_version    INTEGER NOT NULL,
  reason          TEXT
);
INSERT INTO progression_events_v (id, player_id, type, amount, attribute, source_type, source_id, idempotency_key,
    occurred_at, game_day, hlc, device_id, rule_version)
  SELECT id, player_id, type, amount, attribute, source_type, source_id, idempotency_key,
    occurred_at, game_day, hlc, device_id, rule_version
  FROM progression_events WHERE attribute IS NULL OR attribute IN (${ATTRS});
DROP TABLE progression_events;
ALTER TABLE progression_events_v RENAME TO progression_events;
CREATE INDEX ix_events_player_day ON progression_events(player_id, game_day);
CREATE INDEX ix_events_player_hlc ON progression_events(player_id, hlc);
CREATE TRIGGER progression_events_no_update BEFORE UPDATE ON progression_events
BEGIN SELECT RAISE(ABORT, 'progression_events is immutable'); END;
CREATE TRIGGER progression_events_no_delete BEFORE DELETE ON progression_events
BEGIN SELECT RAISE(ABORT, 'progression_events is immutable'); END;

-- quests: atributos novos e categoria maior (weekly:2026-11-09:codigo).
CREATE TABLE quests_v (
  id                  TEXT PRIMARY KEY,
  player_id           TEXT NOT NULL REFERENCES player(id),
  kind                TEXT NOT NULL CHECK (kind IN ('main','side','habit','special','emergency','recovery')),
  title               TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  description         TEXT NOT NULL DEFAULT '',
  category            TEXT NOT NULL DEFAULT 'geral',
  attribute           TEXT NOT NULL CHECK (attribute IN (${ATTRS})),
  secondary_attribute TEXT CHECK (secondary_attribute IS NULL OR secondary_attribute IN (${ATTRS})),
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
INSERT INTO quests_v SELECT * FROM quests WHERE attribute IN (${ATTRS});
DROP TABLE quests;
ALTER TABLE quests_v RENAME TO quests;
CREATE INDEX ix_quests_player_status ON quests(player_id, status, due_at);
CREATE INDEX ix_quests_category ON quests(player_id, category);

-- Daily em cadeia: item só libera depois do anterior.
ALTER TABLE daily_quests ADD COLUMN sequential INTEGER NOT NULL DEFAULT 0 CHECK (sequential IN (0,1));

-- Histórico de rank (sobe e desce com o Radiant, por isso sem UNIQUE por rank).
CREATE TABLE rank_changes (
  id          TEXT PRIMARY KEY,
  player_id   TEXT NOT NULL REFERENCES player(id),
  from_rank   TEXT NOT NULL,
  to_rank     TEXT NOT NULL,
  calculated  TEXT NOT NULL,
  average     REAL NOT NULL,
  radiant     INTEGER NOT NULL CHECK (radiant IN (0,1)),
  reason      TEXT NOT NULL,
  at          TEXT NOT NULL
);
CREATE INDEX ix_rank_changes_player ON rank_changes(player_id, at);
CREATE TRIGGER rank_changes_no_update BEFORE UPDATE ON rank_changes
BEGIN SELECT RAISE(ABORT, 'rank_changes is immutable'); END;
CREATE TRIGGER rank_changes_no_delete BEFORE DELETE ON rank_changes
BEGIN SELECT RAISE(ABORT, 'rank_changes is immutable'); END;

-- Partidas lançadas à mão. Campos opcionais ficam NULL (nada é inventado).
CREATE TABLE matches (
  id           TEXT PRIMARY KEY,
  player_id    TEXT NOT NULL REFERENCES player(id),
  played_at    TEXT NOT NULL,
  mode         TEXT NOT NULL CHECK (mode IN ('competitive','premier','unrated','swiftplay','deathmatch','other')),
  map          TEXT NOT NULL,
  agent        TEXT NOT NULL,
  result       TEXT NOT NULL CHECK (result IN ('win','loss','draw')),
  kills        INTEGER NOT NULL CHECK (kills >= 0),
  deaths       INTEGER NOT NULL CHECK (deaths >= 0),
  assists      INTEGER NOT NULL CHECK (assists >= 0),
  rounds_won   INTEGER,
  rounds_lost  INTEGER,
  acs          INTEGER,
  hs_pct       REAL CHECK (hs_pct IS NULL OR hs_pct BETWEEN 0 AND 100),
  adr          INTEGER,
  first_bloods INTEGER,
  clutches     INTEGER,
  notes        TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL
);
CREATE INDEX ix_matches_player ON matches(player_id, played_at);

CREATE TABLE achievements (
  id        TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES player(id),
  code      TEXT NOT NULL,
  at        TEXT NOT NULL,
  UNIQUE (player_id, code)
);
`;
