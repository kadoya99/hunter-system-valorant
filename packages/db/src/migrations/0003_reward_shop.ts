/**
 * Fase 5: Reward Shop. Tabelas da seção "Economia" da arquitetura.
 * Rotação, temporadas, wishlist e baús ficam para depois.
 */
export const m0003_reward_shop = `
CREATE TABLE reward_categories (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL,
  kind  TEXT NOT NULL UNIQUE CHECK (kind IN ('leisure','gaming','shopping','experience','hobby','premium','mystery','essential'))
);

INSERT INTO reward_categories (id, name, kind) VALUES
  ('cat-leisure',    'Lazer',        'leisure'),
  ('cat-gaming',     'Jogos',        'gaming'),
  ('cat-shopping',   'Compras',      'shopping'),
  ('cat-experience', 'Experiências', 'experience'),
  ('cat-hobby',      'Hobby',        'hobby'),
  ('cat-premium',    'Premium',      'premium'),
  ('cat-mystery',    'Mistério',     'mystery'),
  -- Existe só para ser recusada: necessidade básica não se compra com AP.
  ('cat-essential',  'Essencial',    'essential');

CREATE TABLE rewards (
  id                     TEXT PRIMARY KEY,
  player_id              TEXT NOT NULL REFERENCES player(id),
  category_id            TEXT NOT NULL REFERENCES reward_categories(id),
  name                   TEXT NOT NULL,
  description            TEXT,
  cost_ap                INTEGER NOT NULL CHECK (cost_ap > 0),
  tier                   TEXT NOT NULL CHECK (tier IN ('small','mid','premium')),
  min_rank               TEXT NOT NULL DEFAULT 'E' CHECK (min_rank IN ('E','D','C','B','A','S')),
  required_achievement_id TEXT,
  valid_hours            INTEGER CHECK (valid_hours IS NULL OR valid_hours > 0),
  stock                  INTEGER CHECK (stock IS NULL OR stock >= 0),
  cooldown_hours         INTEGER CHECK (cooldown_hours IS NULL OR cooldown_hours > 0),
  gaming_unlock_minutes  INTEGER CHECK (gaming_unlock_minutes IS NULL OR gaming_unlock_minutes > 0),
  active                 INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  season_id              TEXT,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL
);
CREATE INDEX ix_rewards_player ON rewards(player_id, active);

-- A compra debita via progression_events na mesma transação.
CREATE TABLE reward_transactions (
  id               TEXT PRIMARY KEY,
  player_id        TEXT NOT NULL REFERENCES player(id),
  reward_id        TEXT NOT NULL REFERENCES rewards(id),
  reward_name      TEXT NOT NULL,
  cost_ap          INTEGER NOT NULL CHECK (cost_ap > 0),
  idempotency_key  TEXT NOT NULL UNIQUE,
  status           TEXT NOT NULL CHECK (status IN ('purchased','redeemed','expired','refunded')),
  purchased_at     TEXT NOT NULL,
  redeemed_at      TEXT,
  expires_at       TEXT,
  refunded_at      TEXT
);
CREATE INDEX ix_reward_tx_player ON reward_transactions(player_id, purchased_at);
CREATE INDEX ix_reward_tx_reward ON reward_transactions(reward_id, purchased_at);

-- Histórico de compra não se apaga; só muda de status.
CREATE TRIGGER reward_transactions_no_delete BEFORE DELETE ON reward_transactions
BEGIN SELECT RAISE(ABORT, 'reward_transactions é imutável'); END;
CREATE TRIGGER reward_transactions_frozen BEFORE UPDATE ON reward_transactions
WHEN OLD.cost_ap <> NEW.cost_ap OR OLD.reward_id <> NEW.reward_id OR OLD.idempotency_key <> NEW.idempotency_key OR OLD.purchased_at <> NEW.purchased_at
BEGIN SELECT RAISE(ABORT, 'preço e data da compra não mudam'); END;
`;
