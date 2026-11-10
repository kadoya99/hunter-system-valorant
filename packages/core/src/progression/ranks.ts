import { ATTRIBUTES, type AttributeMap } from "../attributes.ts";

/**
 * Rank do System (E → S). Não tem relação com o elo do Valorant.
 *
 * Regra do jogador (2026-11-09):
 * 1. O rank calculado vem da média dos 10 atributos.
 * 2. Quem ainda não é Radiant recebe −1 nível (A calculado → B).
 * 3. Ao marcar Radiant, a penalidade sai e o rank volta a ser o calculado.
 * 4. E é o piso: E com penalidade continua E.
 */
export const RANKS = ["E", "D", "C", "B", "A", "S"] as const;
export type Rank = (typeof RANKS)[number];

/** Média mínima para cada rank calculado. */
export const RANK_THRESHOLDS: Record<Rank, number> = { E: 0, D: 40, C: 55, B: 65, A: 72, S: 85 };

export function averageOf(stats: AttributeMap): number {
  const sum = ATTRIBUTES.reduce((s, a) => s + stats[a], 0);
  return Math.round((sum / ATTRIBUTES.length) * 10) / 10;
}

export function calculatedRank(average: number): Rank {
  let r: Rank = "E";
  for (const rank of RANKS) if (average >= RANK_THRESHOLDS[rank]) r = rank;
  return r;
}

export function applyRadiantPenalty(rank: Rank, radiant: boolean): Rank {
  if (radiant) return rank;
  return RANKS[Math.max(0, RANKS.indexOf(rank) - 1)]!;
}

export interface RankStatus {
  average: number;
  calculated: Rank;
  radiant: boolean;
  /** true quando o −1 foi aplicado de fato (não vale para E). */
  penaltyApplied: boolean;
  final: Rank;
  /** Próximo rank calculado e quanto falta de média. null no S. */
  next: { rank: Rank; average: number; missing: number } | null;
}

export function rankStatus(stats: AttributeMap, radiant: boolean): RankStatus {
  const average = averageOf(stats);
  const calculated = calculatedRank(average);
  const final = applyRadiantPenalty(calculated, radiant);
  const i = RANKS.indexOf(calculated);
  const nextRank = i < RANKS.length - 1 ? RANKS[i + 1]! : null;
  return {
    average,
    calculated,
    radiant,
    penaltyApplied: final !== calculated,
    final,
    next: nextRank
      ? { rank: nextRank, average: RANK_THRESHOLDS[nextRank], missing: Math.round((RANK_THRESHOLDS[nextRank] - average) * 10) / 10 }
      : null,
  };
}
