/**
 * Integração com a HenrikDev API (partidas importadas) e trava de rank.
 */
export const m0005_henrik = `
ALTER TABLE matches ADD COLUMN external_id TEXT;
ALTER TABLE matches ADD COLUMN source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','henrik'));
-- A mesma partida da Riot nunca entra duas vezes para o mesmo jogador.
CREATE UNIQUE INDEX ux_matches_external ON matches(player_id, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE integration_settings (
  player_id      TEXT PRIMARY KEY REFERENCES player(id),
  riot_id        TEXT NOT NULL DEFAULT '',
  region         TEXT NOT NULL DEFAULT 'br' CHECK (region IN ('br','latam','na','eu','ap','kr')),
  -- Chave da HenrikDev. Fica só neste banco, no PC do jogador.
  api_key        TEXT NOT NULL DEFAULT '',
  rank_gate      INTEGER NOT NULL DEFAULT 1 CHECK (rank_gate IN (0,1)),
  last_import_at TEXT
);
`;
