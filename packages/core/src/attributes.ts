/**
 * Os 10 atributos do jogador de Valorant. Escala de 0 a 100.
 * O código curto vai para o banco; o nome e a descrição vão para a tela.
 */
export const ATTRIBUTES = ["FLICK", "TRACK", "MOVE", "REACT", "XHAIR", "PERC", "SENSE", "UTIL", "TEAM", "MIND"] as const;
export type Attribute = (typeof ATTRIBUTES)[number];

export type AttributeMap = Record<Attribute, number>;

export const ATTRIBUTE_MAX = 100;

export interface AttributeInfo {
  name: string;
  covers: string[];
}

export const ATTRIBUTE_INFO: Record<Attribute, AttributeInfo> = {
  FLICK: { name: "Flick", covers: ["Velocidade para levar a mira ao alvo", "Troca rápida entre adversários", "Microajustes", "Alvos em posições diferentes"] },
  TRACK: { name: "Tracking", covers: ["Acompanhar alvo em movimento", "Manter a mira no alvo", "Controle de spray", "Controle de recuo"] },
  MOVE: { name: "Movimentação", covers: ["Counter-strafe", "Strafe", "Wide, shoulder, jiggle e jump peek", "Dash e teleporte dos agentes"] },
  REACT: { name: "Reação", covers: ["Tempo de resposta", "Reflexo em confronto inesperado", "Decisão rápida no duelo"] },
  XHAIR: { name: "Crosshair Placement", covers: ["Altura da mira", "Mira nos ângulos", "Pré-aim e pré-fire", "Antecipar a posição do inimigo"] },
  PERC: { name: "Percepção", covers: ["Minimapa", "Passos e reloads", "Reconhecer habilidades", "Kill feed", "Ângulos e off-angles"] },
  SENSE: { name: "Game Sense", covers: ["Economia", "Rotações e timing", "Posicionamento", "Prever e se adaptar ao adversário"] },
  UTIL: { name: "Utilitários", covers: ["Uso das habilidades", "Lineups", "Combos de habilidades", "Sinergia com o time", "Ultimate"] },
  TEAM: { name: "Trabalho em equipe", covers: ["Trade kills", "Call-outs", "Execuções e retakes", "Comunicação e sincronia"] },
  MIND: { name: "Mentalidade", covers: ["Controle de tilt", "Consistência e concentração", "Resistência em sessões longas", "Clutch e pressão"] },
};

/**
 * Linha de base informada pelo jogador em 2026-11-09 (identificação IMT 1).
 * Entra no ledger como evento "baseline" no Despertar; nunca é sobrescrita.
 */
export const DEFAULT_BASELINE: AttributeMap = {
  FLICK: 74, TRACK: 78, MOVE: 68, REACT: 76, XHAIR: 70, PERC: 83, SENSE: 75, UTIL: 70, TEAM: 76, MIND: 76,
};

export function emptyAttributes(): AttributeMap {
  return { FLICK: 0, TRACK: 0, MOVE: 0, REACT: 0, XHAIR: 0, PERC: 0, SENSE: 0, UTIL: 0, TEAM: 0, MIND: 0 };
}

export function isAttribute(v: string): v is Attribute {
  return (ATTRIBUTES as readonly string[]).includes(v);
}

/** Atributos do mais baixo para o mais alto. Empate: ordem da lista. */
export function weakestAttributes(stats: AttributeMap): Attribute[] {
  return [...ATTRIBUTES].sort((a, b) => stats[a] - stats[b] || ATTRIBUTES.indexOf(a) - ATTRIBUTES.indexOf(b));
}
