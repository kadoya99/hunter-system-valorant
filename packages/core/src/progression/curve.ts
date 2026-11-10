/**
 * Curva de nível. Todos os números ficam em CurveConfig para recalibrar
 * depois de medir a média real de XP por dia (fim da Fase 2).
 */
export const MAX_LEVEL = 100;

export interface CurveConfig {
  base: number;
  factor: number;
  exponent: number;
}

export const DEFAULT_CURVE: CurveConfig = { base: 50, factor: 3.5, exponent: 1.5 };

/** XP necessário para ir do nível `level` para `level + 1`. */
export function xpToNext(level: number, curve: CurveConfig = DEFAULT_CURVE): number {
  if (!Number.isInteger(level) || level < 1 || level >= MAX_LEVEL) {
    throw new RangeError(`xpToNext: nível fora do intervalo 1..${MAX_LEVEL - 1}: ${level}`);
  }
  return curve.base + Math.round(curve.factor * level ** curve.exponent);
}

/** XP total acumulado necessário para estar no nível `level`. Nível 1 = 0. */
export function totalXpForLevel(level: number, curve: CurveConfig = DEFAULT_CURVE): number {
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) {
    throw new RangeError(`totalXpForLevel: nível inválido: ${level}`);
  }
  let total = 0;
  for (let n = 1; n < level; n++) total += xpToNext(n, curve);
  return total;
}

export interface LevelInfo {
  level: number;
  totalXp: number;
  /** XP ganho dentro do nível atual. */
  xpIntoLevel: number;
  /** XP do nível atual até o próximo. `null` no nível máximo. */
  xpForNext: number | null;
}

export function levelFromTotalXp(totalXp: number, curve: CurveConfig = DEFAULT_CURVE): LevelInfo {
  if (!Number.isInteger(totalXp) || totalXp < 0) {
    throw new RangeError(`levelFromTotalXp: XP inválido: ${totalXp}`);
  }
  let level = 1;
  let remaining = totalXp;
  while (level < MAX_LEVEL) {
    const need = xpToNext(level, curve);
    if (remaining < need) return { level, totalXp, xpIntoLevel: remaining, xpForNext: need };
    remaining -= need;
    level++;
  }
  return { level: MAX_LEVEL, totalXp, xpIntoLevel: remaining, xpForNext: null };
}
