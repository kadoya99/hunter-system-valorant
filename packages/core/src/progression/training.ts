import { ATTRIBUTE_INFO, ATTRIBUTE_MAX, ATTRIBUTES, type Attribute, type AttributeMap } from "../attributes.ts";

/**
 * Evolução dos atributos. Nada sobe direto: missões e partidas dão
 * pontos de treino (TP) no atributo trabalhado, e o +1 só acontece quando
 * o treino acumulado paga o custo do próximo ponto.
 *
 * O custo cresce 5% por ponto: subir de 68 para 69 custa 22 TP,
 * de 90 para 91 custa 65 TP e de 99 para 100 custa 101 TP.
 * Assim a evolução fica lenta perto do topo, como no jogo de verdade.
 */
export interface TrainingConfig {
  baseCost: number;
  /** Atributo em que o custo é igual a baseCost. */
  pivot: number;
  growth: number;
  /** Máximo de +1 por atributo por dia do jogo. */
  maxGainsPerDay: number;
}

export const DEFAULT_TRAINING: TrainingConfig = { baseCost: 15, pivot: 60, growth: 1.05, maxGainsPerDay: 1 };

/** TP necessários para ir de `value` para `value + 1`. */
export function trainingCost(value: number, cfg: TrainingConfig = DEFAULT_TRAINING): number {
  if (!Number.isInteger(value) || value < 0 || value >= ATTRIBUTE_MAX) {
    throw new RangeError(`trainingCost: atributo fora de 0..${ATTRIBUTE_MAX - 1}: ${value}`);
  }
  return Math.max(1, Math.round(cfg.baseCost * cfg.growth ** (value - cfg.pivot)));
}

export interface AttributeGain {
  attribute: Attribute;
  from: number;
  to: number;
  cost: number;
  reason: string;
}

/**
 * Quais atributos sobem agora. No máximo um +1 por atributo por dia;
 * o treino que sobra fica guardado para os próximos dias.
 */
export function pendingGains(
  stats: AttributeMap,
  training: AttributeMap,
  gainsToday: Partial<Record<Attribute, number>>,
  cfg: TrainingConfig = DEFAULT_TRAINING,
): AttributeGain[] {
  const out: AttributeGain[] = [];
  for (const a of ATTRIBUTES) {
    const v = stats[a];
    if (v >= ATTRIBUTE_MAX) continue;
    if ((gainsToday[a] ?? 0) >= cfg.maxGainsPerDay) continue;
    const cost = trainingCost(v, cfg);
    if (training[a] < cost) continue;
    out.push({ attribute: a, from: v, to: v + 1, cost, reason: `${ATTRIBUTE_INFO[a].name} ${v} → ${v + 1}: ${cost} TP de treino acumulado` });
  }
  return out;
}

/** Quanto falta (em TP) para o próximo +1 de cada atributo. */
export function trainingProgress(stats: AttributeMap, training: AttributeMap, cfg: TrainingConfig = DEFAULT_TRAINING) {
  const out = {} as Record<Attribute, { have: number; need: number | null }>;
  for (const a of ATTRIBUTES) {
    out[a] = { have: training[a], need: stats[a] >= ATTRIBUTE_MAX ? null : trainingCost(stats[a], cfg) };
  }
  return out;
}
