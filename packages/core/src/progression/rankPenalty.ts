import { applyRadiantPenalty, calculatedRank, type Rank } from "./ranks.ts";

/** Rank final do System a partir da média: faixa calculada e −1 sem Radiant. */
export function finalRank(average: number, radiant: boolean): Rank {
  if (!Number.isFinite(average) || average < 0 || average > 100) {
    throw new RangeError(`finalRank: média fora de 0..100: ${average}`);
  }
  return applyRadiantPenalty(calculatedRank(average), radiant);
}
