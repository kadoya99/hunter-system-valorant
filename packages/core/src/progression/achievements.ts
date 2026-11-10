import type { Rank } from "./ranks.ts";

/**
 * Conquistas e marcos. Cada uma é checada a partir de fatos do banco,
 * nunca de autodeclaração. Recompensa pequena de propósito: o prêmio
 * de verdade é a evolução nos atributos.
 */
export interface AchievementFacts {
  level: number;
  dailiesCompleted: number;
  matchesLogged: number;
  specialsCompleted: number;
  weekliesCompleted: number;
  highestAttribute: number;
  rank: Rank;
  radiant: boolean;
}

export interface AchievementDef {
  code: string;
  title: string;
  description: string;
  xp: number;
  ap: number;
  met: (f: AchievementFacts) => boolean;
}

const RANK_ORDER: Rank[] = ["E", "D", "C", "B", "A", "S"];
const rankAtLeast = (r: Rank, min: Rank) => RANK_ORDER.indexOf(r) >= RANK_ORDER.indexOf(min);

export const ACHIEVEMENTS: AchievementDef[] = [
  { code: "first_daily", title: "Primeiro aquecimento", description: "Concluir a primeira Daily Quest", xp: 20, ap: 5, met: (f) => f.dailiesCompleted >= 1 },
  { code: "daily_7", title: "Uma semana no Range", description: "7 Daily Quests concluídas", xp: 60, ap: 15, met: (f) => f.dailiesCompleted >= 7 },
  { code: "daily_30", title: "Rotina de profissional", description: "30 Daily Quests concluídas", xp: 150, ap: 40, met: (f) => f.dailiesCompleted >= 30 },
  { code: "daily_100", title: "Cem aquecimentos", description: "100 Daily Quests concluídas", xp: 300, ap: 80, met: (f) => f.dailiesCompleted >= 100 },
  { code: "match_10", title: "Analista", description: "10 partidas lançadas", xp: 40, ap: 10, met: (f) => f.matchesLogged >= 10 },
  { code: "match_50", title: "Banco de dados", description: "50 partidas lançadas", xp: 120, ap: 30, met: (f) => f.matchesLogged >= 50 },
  { code: "weekly_5", title: "Semana fechada", description: "5 missões semanais concluídas", xp: 60, ap: 15, met: (f) => f.weekliesCompleted >= 5 },
  { code: "special_1", title: "Desafiante", description: "Primeiro desafio especial concluído", xp: 50, ap: 15, met: (f) => f.specialsCompleted >= 1 },
  { code: "special_5", title: "Caçador de desafios", description: "5 desafios especiais concluídos", xp: 150, ap: 40, met: (f) => f.specialsCompleted >= 5 },
  { code: "attr_85", title: "Especialista", description: "Um atributo em 85", xp: 80, ap: 20, met: (f) => f.highestAttribute >= 85 },
  { code: "attr_90", title: "Referência", description: "Um atributo em 90", xp: 150, ap: 40, met: (f) => f.highestAttribute >= 90 },
  { code: "attr_100", title: "Perfeição", description: "Um atributo em 100", xp: 400, ap: 100, met: (f) => f.highestAttribute >= 100 },
  { code: "level_10", title: "Level 10", description: "Chegar ao Level 10", xp: 0, ap: 20, met: (f) => f.level >= 10 },
  { code: "level_25", title: "Level 25", description: "Chegar ao Level 25", xp: 0, ap: 50, met: (f) => f.level >= 25 },
  { code: "rank_a", title: "Rank A", description: "Rank A no System", xp: 200, ap: 50, met: (f) => rankAtLeast(f.rank, "A") },
  { code: "rank_s", title: "Rank S", description: "Rank S no System", xp: 500, ap: 120, met: (f) => f.rank === "S" },
  { code: "radiant", title: "Radiant", description: "Chegar ao Radiant no Valorant", xp: 500, ap: 150, met: (f) => f.radiant },
];

export function newlyMet(facts: AchievementFacts, unlocked: ReadonlySet<string>): AchievementDef[] {
  return ACHIEVEMENTS.filter((a) => !unlocked.has(a.code) && a.met(facts));
}
