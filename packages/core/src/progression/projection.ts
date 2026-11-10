import { ATTRIBUTE_MAX, emptyAttributes, type AttributeMap } from "../attributes.ts";
import { DomainError } from "../errors.ts";
import { DEFAULT_CURVE, levelFromTotalXp, type CurveConfig, type LevelInfo } from "./curve.ts";
import type { ProgressionEvent } from "./events.ts";

export interface ProgressionState {
  totalXp: number;
  apBalance: number;
  stats: AttributeMap;
  /** Pontos de treino acumulados e ainda não convertidos em +1. */
  training: AttributeMap;
}

export function emptyProgression(): ProgressionState {
  return { totalXp: 0, apBalance: 0, stats: emptyAttributes(), training: emptyAttributes() };
}

export function applyEvent(state: ProgressionState, e: ProgressionEvent): ProgressionState {
  if (!Number.isInteger(e.amount) || e.amount < 0) {
    throw new DomainError("invalid_amount", `Evento ${e.id} com valor inválido: ${e.amount}`);
  }
  const needAttr = () => {
    if (!e.attribute) throw new DomainError("missing_attribute", `Evento ${e.id} sem atributo`);
    return e.attribute;
  };
  switch (e.type) {
    case "xp_granted":
      return { ...state, totalXp: state.totalXp + e.amount };
    case "ap_granted":
      return { ...state, apBalance: state.apBalance + e.amount };
    case "ap_spent":
      if (state.apBalance < e.amount) throw new DomainError("insufficient_ap", "Saldo de AP insuficiente");
      return { ...state, apBalance: state.apBalance - e.amount };
    case "attr_granted": {
      const a = needAttr();
      const value = state.stats[a] + e.amount;
      if (value > ATTRIBUTE_MAX) throw new DomainError("attr_over_max", `${a} passaria de ${ATTRIBUTE_MAX}`);
      return { ...state, stats: { ...state.stats, [a]: value } };
    }
    case "train_granted": {
      const a = needAttr();
      return { ...state, training: { ...state.training, [a]: state.training[a] + e.amount } };
    }
    case "train_spent": {
      const a = needAttr();
      if (state.training[a] < e.amount) throw new DomainError("insufficient_training", `Treino insuficiente em ${a}`);
      return { ...state, training: { ...state.training, [a]: state.training[a] - e.amount } };
    }
  }
}

/** Recalcula tudo do zero. Serve para verificar se o cache bate com o ledger. */
export function project(events: readonly ProgressionEvent[]): ProgressionState {
  return events.reduce(applyEvent, emptyProgression());
}

export function levelOf(state: ProgressionState, curve: CurveConfig = DEFAULT_CURVE): LevelInfo {
  return levelFromTotalXp(state.totalXp, curve);
}
