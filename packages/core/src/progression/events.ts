import type { Attribute } from "../attributes.ts";

/**
 * - xp_granted / ap_granted / ap_spent: como no Hunter System original.
 * - train_granted: pontos de treino num atributo (missão, partida).
 * - train_spent: treino gasto para subir +1 no atributo.
 * - attr_granted: +N no atributo. Linha de base do Despertar ou evolução por treino.
 */
export type ProgressionEventType = "xp_granted" | "ap_granted" | "ap_spent" | "attr_granted" | "train_granted" | "train_spent";

export type EventSource = "quest" | "reward" | "system" | "baseline" | "match" | "training" | "achievement";

/**
 * Linha do livro-razão. Imutável. Saldo, XP total, atributos e treino
 * acumulado são calculados a partir destes eventos.
 */
export interface ProgressionEvent {
  id: string;
  playerId: string;
  type: ProgressionEventType;
  amount: number;
  attribute: Attribute | null;
  sourceType: EventSource;
  sourceId: string;
  /** Mesma ação = mesma chave. O banco recusa a segunda. */
  idempotencyKey: string;
  occurredAt: string;
  gameDay: string;
  hlc: string;
  deviceId: string;
  ruleVersion: number;
  /** Motivo legível ("HS% 31 na partida de Ascent"). Toda evolução tem um. */
  reason: string | null;
}
