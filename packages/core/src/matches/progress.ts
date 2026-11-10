import { countsForEvaluation, type Match } from "./match.ts";

/**
 * Comparação das partidas mais recentes com as anteriores, para saber se o
 * jogador melhorou de verdade. Também serve de trava para o rank subir.
 */
export const COMPARE_WINDOW = 10;
/** Mínimo de partidas avaliáveis para liberar subida de rank. */
export const MIN_MATCHES_FOR_RANK_UP = 10;

export type Verdict = "improved" | "stable" | "declined" | "insufficient";

export interface MetricDelta {
  key: "kd" | "hsPct" | "acs" | "adr";
  label: string;
  recent: number | null;
  previous: number | null;
  delta: number | null;
  trend: "up" | "down" | "flat" | null;
}

export interface ProgressComparison {
  verdict: Verdict;
  window: number;
  counted: number;
  metrics: MetricDelta[];
}

/** Variação mínima para contar como melhora ou piora. */
const THRESHOLD = { kd: 0.05, hsPct: 1, acs: 10, adr: 8 } as const;
const LABEL = { kd: "K/D", hsPct: "HS%", acs: "ACS", adr: "ADR" } as const;

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
}

function windowStats(ms: Match[]) {
  const k = ms.reduce((s, m) => s + m.kills, 0);
  const d = ms.reduce((s, m) => s + m.deaths, 0);
  const pick = (f: (m: Match) => number | null) => mean(ms.map(f).filter((v): v is number => v != null));
  return { kd: ms.length ? (d === 0 ? k : k / d) : null, hsPct: pick((m) => m.hsPct), acs: pick((m) => m.acs), adr: pick((m) => m.adr) };
}

const round = (v: number | null, places: number) => (v == null ? null : Math.round(v * 10 ** places) / 10 ** places);

/**
 * `matches` em qualquer ordem. Compara as N mais recentes com as N anteriores,
 * N = min(10, metade das partidas). Deathmatch e modos extras não contam.
 */
export function compareRecent(matches: readonly Match[]): ProgressComparison {
  const ms = matches.filter(countsForEvaluation).sort((a, b) => b.playedAt.localeCompare(a.playedAt));
  const window = Math.min(COMPARE_WINDOW, Math.floor(ms.length / 2));
  if (window < 3) return { verdict: "insufficient", window, counted: ms.length, metrics: [] };
  const r = windowStats(ms.slice(0, window));
  const p = windowStats(ms.slice(window, window * 2));
  let up = 0, down = 0;
  const metrics = (Object.keys(LABEL) as MetricDelta["key"][]).map((key) => {
    const places = key === "kd" ? 2 : 1;
    const recent = round(r[key], places), previous = round(p[key], places);
    const delta = recent != null && previous != null ? round(recent - previous, places) : null;
    const trend = delta == null ? null : delta >= THRESHOLD[key] ? "up" : delta <= -THRESHOLD[key] ? "down" : "flat";
    if (trend === "up") up++;
    if (trend === "down") down++;
    return { key, label: LABEL[key], recent, previous, delta, trend } satisfies MetricDelta;
  });
  const verdict: Verdict = down > up ? "declined" : up > down ? "improved" : "stable";
  return { verdict, window, counted: ms.length, metrics };
}

export interface RankGateCheck {
  allowed: boolean;
  reason: string;
}

/** O rank só sobe por evolução se houver partidas suficientes e elas não mostrarem piora. */
export function rankGate(cmp: ProgressComparison): RankGateCheck {
  if (cmp.counted < MIN_MATCHES_FOR_RANK_UP) {
    return { allowed: false, reason: `Faltam partidas: ${cmp.counted}/${MIN_MATCHES_FOR_RANK_UP} lançadas ou importadas` };
  }
  if (cmp.verdict === "declined") {
    return { allowed: false, reason: `Últimas ${cmp.window} partidas pioraram em relação às ${cmp.window} anteriores` };
  }
  return { allowed: true, reason: cmp.verdict === "improved" ? "Partidas recentes melhoraram" : "Partidas recentes estáveis" };
}
