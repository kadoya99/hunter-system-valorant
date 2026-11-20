/**
 * 0.3.0: tarefa do Kovaaks e fim da Penalty Zone.
 *
 * - daily_quests ganha o tipo 'kovaaks' (o CHECK antigo só aceitava
 *   'daily' e 'penalty') e a coluna unlock_at (Kovaaks libera às 19:00).
 * - penalties é reconstruída junto porque aponta para daily_quests; os
 *   dados das duas são copiados sem mudança.
 * - Penalidade ativa e Penalty Quest aberta são encerradas: a Penalty Zone saiu.
 */
export const m0007_kovaaks = `
CREATE TABLE daily_quests_v (
  id            TEXT PRIMARY KEY,
  player_id     TEXT NOT NULL REFERENCES player(id),
  game_day      TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('daily','kovaaks','penalty')),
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
  sequential    INTEGER NOT NULL DEFAULT 0 CHECK (sequential IN (0,1)),
  unlock_at     TEXT,
  UNIQUE (player_id, game_day, kind)
);
INSERT INTO daily_quests_v (id, player_id, game_day, kind, title, status, penalizable, deadline_at, items_json,
    created_at, updated_at, completed_at, excuse_reason, penalty_id, sequential)
  SELECT id, player_id, game_day, kind, title, status, penalizable, deadline_at, items_json,
    created_at, updated_at, completed_at, excuse_reason, penalty_id, sequential
  FROM daily_quests;

CREATE TABLE penalties_v (
  id                TEXT PRIMARY KEY,
  player_id         TEXT NOT NULL REFERENCES player(id),
  level             INTEGER NOT NULL CHECK (level BETWEEN 1 AND 3),
  reason            TEXT NOT NULL,
  source_daily_id   TEXT NOT NULL REFERENCES daily_quests_v(id),
  started_at        TEXT NOT NULL,
  block_ends_at     TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('active','resolved','expired')),
  resolved_at       TEXT,
  penalty_quest_id  TEXT,
  ap_lost           INTEGER NOT NULL DEFAULT 0 CHECK (ap_lost >= 0)
);
INSERT INTO penalties_v SELECT id, player_id, level, reason, source_daily_id, started_at, block_ends_at,
    status, resolved_at, penalty_quest_id, ap_lost FROM penalties;

DROP TABLE penalties;
DROP TABLE daily_quests;
ALTER TABLE daily_quests_v RENAME TO daily_quests;
ALTER TABLE penalties_v RENAME TO penalties;
CREATE INDEX ix_daily_status ON daily_quests(player_id, status);
CREATE UNIQUE INDEX ux_one_active_penalty ON penalties(player_id) WHERE status = 'active';
CREATE INDEX ix_penalties_started ON penalties(player_id, started_at);

UPDATE penalties SET status = 'resolved', resolved_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE status = 'active';
UPDATE daily_quests SET status = 'excused', excuse_reason = 'Penalty Zone removida na versão 0.3.0',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE kind = 'penalty' AND status = 'active';
`;
