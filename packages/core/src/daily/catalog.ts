import type { Attribute } from "../attributes.ts";

/**
 * Catálogo da Daily Quest de Valorant. Tudo aqui é dado, não regra:
 * mudar treino, meta ou ordem não exige mexer no motor.
 */

export type ActivityCategory = "aim" | "movement" | "knowledge" | "match";
export type ActivityUnit = "minutes" | "bots" | "games" | "check";

export interface ActivityDef {
  code: string;
  label: string;
  category: ActivityCategory;
  attribute: Attribute;
  unit: ActivityUnit;
  /** Pontos de treino que o item dá no atributo quando a Daily é concluída. */
  tp: number;
  /** Valores dos botões rápidos de progresso. */
  quickSteps: number[];
  /** Piso: a meta nunca cai abaixo disso. */
  min: number;
  /** Teto da progressão semanal. */
  goal: number;
  /** Multiplicador por semana boa. 1 = meta fixa. */
  growth: number;
  minIncrement: number;
  startRatio: number;
  defaultStart: number;
  baselineQuestion: string | null;
}

/** Meta fixa: não sobe nem desce com a avaliação semanal. */
function fixed(target: number) {
  return { min: target, goal: target, growth: 1, minIncrement: 0, startRatio: 1, defaultStart: target, baselineQuestion: null };
}

export const ACTIVITIES: Record<string, ActivityDef> = {
  drones: {
    code: "drones", label: "Range: atirar nos drones", category: "aim", attribute: "TRACK", unit: "minutes",
    tp: 4, quickSteps: [1, 5], ...fixed(10),
  },
  bots_vandal: {
    code: "bots_vandal", label: "Range: bots com Vandal", category: "aim", attribute: "FLICK", unit: "minutes",
    tp: 2, quickSteps: [1, 5], ...fixed(5),
  },
  bots_guardian: {
    code: "bots_guardian", label: "Range: bots com Guardian", category: "aim", attribute: "XHAIR", unit: "minutes",
    tp: 2, quickSteps: [1, 3], ...fixed(3),
  },
  bots_sheriff: {
    code: "bots_sheriff", label: "Range: bots com Sheriff", category: "aim", attribute: "FLICK", unit: "minutes",
    tp: 1, quickSteps: [1, 2], ...fixed(2),
  },
  hard_sheriff: {
    code: "hard_sheriff", label: "Prática de bots no difícil com Sheriff", category: "aim", attribute: "REACT", unit: "bots",
    tp: 3, quickSteps: [10, 20], ...fixed(60),
  },
  // Só aparece na Penalty Quest.
  dm_headshot: {
    code: "dm_headshot", label: "Deathmatch mirando só na cabeça", category: "match", attribute: "XHAIR", unit: "games",
    tp: 0, quickSteps: [1], ...fixed(1),
  },
};

export type DayLoad = "normal";

export interface PlannedItem {
  code: string;
  /** Número da missão na cadeia (1, 2, 3). Itens do mesmo grupo formam uma missão. */
  group: number;
  anchor: string;
  alt?: string;
}

export interface DayPlan {
  title: string;
  load: DayLoad;
  /** Cada item só libera depois que o anterior estiver completo. */
  sequential: boolean;
  items: PlannedItem[];
}

export const CHAIN_GROUPS: Record<number, string> = {
  1: "Missão 1 · Drones",
  2: "Missão 2 · Bots no Range",
  3: "Missão 3 · 60 bots no difícil",
};

/**
 * Cadeia obrigatória pedida em 2026-11-09. Igual todos os dias:
 * drones 10 min → bots (Vandal 5, Guardian 3, Sheriff 2) → 60 bots no difícil de Sheriff.
 */
const CHAIN: DayPlan = {
  title: "Aquecimento obrigatório",
  load: "normal",
  sequential: true,
  items: [
    { code: "drones", group: 1, anchor: CHAIN_GROUPS[1]! },
    { code: "bots_vandal", group: 2, anchor: CHAIN_GROUPS[2]! },
    { code: "bots_guardian", group: 2, anchor: CHAIN_GROUPS[2]! },
    { code: "bots_sheriff", group: 2, anchor: CHAIN_GROUPS[2]! },
    { code: "hard_sheriff", group: 3, anchor: CHAIN_GROUPS[3]! },
  ],
};

export const WEEK_PLAN: Record<number, DayPlan> = { 0: CHAIN, 1: CHAIN, 2: CHAIN, 3: CHAIN, 4: CHAIN, 5: CHAIN, 6: CHAIN };

export const LOAD_FACTOR: Record<DayLoad, Record<ActivityCategory, number>> = {
  normal: { aim: 1, movement: 1, knowledge: 1, match: 1 },
};

/** Trocas de item (não há nenhuma na cadeia atual). */
export const ALTERNATIVES: Record<string, string> = {};
