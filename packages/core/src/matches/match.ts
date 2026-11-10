import type { Attribute } from "../attributes.ts";
import { DomainError } from "../errors.ts";

/**
 * Partidas lançadas à mão pelo jogador (tela de fim de partida ou tracker).
 * O System nunca inventa número: campo vazio fica null e não conta.
 */
export const MATCH_MODES = ["competitive", "premier", "unrated", "swiftplay", "deathmatch", "other"] as const;
export type MatchMode = (typeof MATCH_MODES)[number];

export type MatchResult = "win" | "loss" | "draw";

export interface MatchInput {
  playedAt?: string;
  mode: MatchMode;
  map: string;
  agent: string;
  result: MatchResult;
  kills: number;
  deaths: number;
  assists: number;
  /** Rounds ganhos / perdidos pelo time. Opcional. */
  roundsWon?: number | null;
  roundsLost?: number | null;
  acs?: number | null;
  hsPct?: number | null;
  adr?: number | null;
  firstBloods?: number | null;
  clutches?: number | null;
  notes?: string;
}

export interface Match extends Required<Omit<MatchInput, "notes" | "playedAt">> {
  id: string;
  /** Id da partida na Riot quando veio da API; null quando lançada à mão. */
  externalId: string | null;
  source: "manual" | "henrik";
  playerId: string;
  playedAt: string;
  notes: string;
  createdAt: string;
}

export interface MatchGain {
  attribute: Attribute;
  tp: number;
  reason: string;
}

const int = (v: number | null | undefined) => v == null || (Number.isInteger(v) && v >= 0);

export function validateMatch(m: MatchInput): void {
  if (!(MATCH_MODES as readonly string[]).includes(m.mode)) throw new DomainError("invalid_mode", "Modo inválido");
  if (!["win", "loss", "draw"].includes(m.result)) throw new DomainError("invalid_result", "Resultado inválido");
  if (!m.map.trim()) throw new DomainError("map_required", "Informe o mapa");
  if (!m.agent.trim()) throw new DomainError("agent_required", "Informe o agente");
  for (const [k, v] of Object.entries({ kills: m.kills, deaths: m.deaths, assists: m.assists, roundsWon: m.roundsWon, roundsLost: m.roundsLost, acs: m.acs, adr: m.adr, firstBloods: m.firstBloods, clutches: m.clutches })) {
    if (!int(v)) throw new DomainError("invalid_stat", `Valor inválido em ${k}: use número inteiro, 0 ou mais`);
  }
  if (m.kills > 80 || m.deaths > 80 || m.assists > 80) throw new DomainError("invalid_stat", "K/D/A acima de 80 não parece real");
  if (m.acs != null && m.acs > 1000) throw new DomainError("invalid_stat", "ACS acima de 1000 não parece real");
  if (m.adr != null && m.adr > 700) throw new DomainError("invalid_stat", "ADR acima de 700 não parece real");
  if (m.hsPct != null && (!Number.isFinite(m.hsPct) || m.hsPct < 0 || m.hsPct > 100)) throw new DomainError("invalid_stat", "HS% vai de 0 a 100");
}

export function kd(m: Pick<Match, "kills" | "deaths">): number {
  return m.deaths === 0 ? m.kills : Math.round((m.kills / m.deaths) * 100) / 100;
}

/** Só partidas de verdade (não deathmatch nem modo extra) contam para a avaliação de jogo. */
export function countsForEvaluation(m: Pick<MatchInput, "mode">): boolean {
  return m.mode !== "deathmatch" && m.mode !== "other";
}

/**
 * Regras de avaliação. Cada linha diz o critério e o motivo que fica no
 * histórico. Partida ruim não tira ponto; só não dá treino.
 */
export function evaluateMatch(m: MatchInput): MatchGain[] {
  const out: MatchGain[] = [];
  const add = (attribute: Attribute, tp: number, reason: string) => out.push({ attribute, tp, reason });
  const where = `${m.agent} em ${m.map}`;

  if (m.mode === "deathmatch") {
    if (m.hsPct != null && m.hsPct >= 30) add("XHAIR", 1, `Deathmatch com ${m.hsPct}% de HS (${where})`);
    return out;
  }
  if (m.hsPct != null && m.hsPct >= 30) add("XHAIR", 3, `HS% ${m.hsPct} (meta: 30) · ${where}`);
  else if (m.hsPct != null && m.hsPct >= 22) add("XHAIR", 1, `HS% ${m.hsPct} (meta: 22) · ${where}`);

  const ratio = m.deaths === 0 ? m.kills : m.kills / m.deaths;
  if (ratio >= 1.3) {
    add("FLICK", 2, `K/D ${ratio.toFixed(2)} (meta: 1,30) · ${where}`);
    add("REACT", 1, `K/D ${ratio.toFixed(2)} (meta: 1,30) · ${where}`);
  }
  if (m.acs != null && m.acs >= 250) add("SENSE", 2, `ACS ${m.acs} (meta: 250) · ${where}`);
  if (m.adr != null && m.adr >= 160) add("TRACK", 1, `ADR ${m.adr} (meta: 160) · ${where}`);
  if (m.assists >= 7) {
    add("TEAM", 2, `${m.assists} assistências (meta: 7) · ${where}`);
    add("UTIL", 1, `${m.assists} assistências (meta: 7) · ${where}`);
  }
  if (m.firstBloods != null && m.firstBloods >= 4) add("MOVE", 1, `${m.firstBloods} first bloods (meta: 4) · ${where}`);
  if (m.clutches != null && m.clutches > 0) add("MIND", Math.min(3, m.clutches * 2), `${m.clutches} clutch(es) · ${where}`);
  if (m.result === "loss" && ratio >= 1) add("MIND", 1, `Manteve K/D ${ratio.toFixed(2)} numa derrota · ${where}`);
  return out;
}

export function matchXp(m: Pick<MatchInput, "mode">): number {
  return m.mode === "deathmatch" ? 5 : 15;
}

export interface MatchSummary {
  matches: number;
  wins: number;
  winRate: number | null;
  kd: number | null;
  avgAcs: number | null;
  avgHs: number | null;
  avgAdr: number | null;
  /** Desvio padrão do ACS: quanto menor, mais consistente. null com menos de 3 partidas com ACS. */
  acsSpread: number | null;
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null);

export function summarizeMatches(all: readonly Match[]): MatchSummary {
  const ms = all.filter(countsForEvaluation);
  const k = ms.reduce((s, m) => s + m.kills, 0);
  const d = ms.reduce((s, m) => s + m.deaths, 0);
  const acs = ms.map((m) => m.acs).filter((v): v is number => v != null);
  const mean = avg(acs);
  const spread =
    acs.length >= 3 && mean != null ? Math.round(Math.sqrt(acs.reduce((s, x) => s + (x - mean) ** 2, 0) / acs.length)) : null;
  const wins = ms.filter((m) => m.result === "win").length;
  return {
    matches: ms.length,
    wins,
    winRate: ms.length ? Math.round((wins / ms.length) * 100) : null,
    kd: ms.length ? (d === 0 ? k : Math.round((k / d) * 100) / 100) : null,
    avgAcs: mean,
    avgHs: avg(ms.map((m) => m.hsPct).filter((v): v is number => v != null)),
    avgAdr: avg(ms.map((m) => m.adr).filter((v): v is number => v != null)),
    acsSpread: spread,
  };
}
