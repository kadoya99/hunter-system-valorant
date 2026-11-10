import type { Attribute } from "../attributes.ts";

export const DIFFICULTIES = ["trivial", "easy", "medium", "hard", "extreme"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export interface RewardConfig {
  baseXp: Record<Difficulty, number>;
  /** Pontos de treino no atributo principal. O secundário recebe metade (mínimo 1). */
  trainingPoints: Record<Difficulty, number>;
  /** A partir desse XP no dia, cada XP novo rende `overCapRate`. */
  dailySoftCap: number;
  overCapRate: number;
  /** AP = XP efetivo × apRatio (arredondado). */
  apRatio: number;
}

export const DEFAULT_REWARDS: RewardConfig = {
  baseXp: { trivial: 10, easy: 20, medium: 40, hard: 80, extreme: 150 },
  trainingPoints: { trivial: 1, easy: 2, medium: 4, hard: 6, extreme: 10 },
  dailySoftCap: 400,
  overCapRate: 0.5,
  apRatio: 0.25,
};

/** Teto suave: o que passa do teto diário rende só uma fração. */
export function applyDailySoftCap(
  baseXp: number,
  xpAlreadyToday: number,
  cfg: Pick<RewardConfig, "dailySoftCap" | "overCapRate"> = DEFAULT_REWARDS,
): number {
  const room = Math.max(0, cfg.dailySoftCap - xpAlreadyToday);
  const full = Math.min(baseXp, room);
  const over = baseXp - full;
  return full + Math.floor(over * cfg.overCapRate);
}

export interface QuestRewardInput {
  difficulty: Difficulty;
  attribute: Attribute;
  secondaryAttribute: Attribute | null;
  xpAlreadyToday: number;
}

export interface QuestReward {
  xp: number;
  ap: number;
  /** Pontos de treino por atributo. Viram +1 só quando pagam o custo. */
  training: Partial<Record<Attribute, number>>;
}

export function computeQuestReward(input: QuestRewardInput, cfg: RewardConfig = DEFAULT_REWARDS): QuestReward {
  const xp = applyDailySoftCap(cfg.baseXp[input.difficulty], input.xpAlreadyToday, cfg);
  const ap = Math.round(xp * cfg.apRatio);
  const tp = cfg.trainingPoints[input.difficulty];
  const training: Partial<Record<Attribute, number>> = { [input.attribute]: tp };
  const sec = input.secondaryAttribute;
  if (sec && sec !== input.attribute) training[sec] = Math.max(1, Math.floor(tp / 2));
  return { xp, ap, training };
}
