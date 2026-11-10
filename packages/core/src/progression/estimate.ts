import { DEFAULT_CURVE, MAX_LEVEL, totalXpForLevel, type CurveConfig } from "./curve.ts";

/**
 * Quantos dias faltam para chegar em `targetLevel`, dado o XP total atual
 * e a média de XP por dia. Já no nível → 0; média <= 0 → null; arredonda para cima.
 */
export function daysToReachLevel(
  targetLevel: number,
  totalXp: number,
  avgDailyXp: number,
  curve: CurveConfig = DEFAULT_CURVE,
): number | null {
  if (!Number.isInteger(targetLevel) || targetLevel < 1 || targetLevel > MAX_LEVEL) {
    throw new RangeError(`daysToReachLevel: nível fora de 1..${MAX_LEVEL}: ${targetLevel}`);
  }
  const missing = totalXpForLevel(targetLevel, curve) - totalXp;
  if (missing <= 0) return 0;
  if (!(avgDailyXp > 0)) return null;
  return Math.ceil(missing / avgDailyXp);
}
