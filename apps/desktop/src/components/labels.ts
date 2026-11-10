import { ATTRIBUTE_INFO, ATTRIBUTES, type Attribute, type Difficulty, type MatchMode, type QuestKind } from "@hunter/core";

export const ATTRIBUTE_LABEL = Object.fromEntries(ATTRIBUTES.map((a) => [a, ATTRIBUTE_INFO[a].name])) as Record<Attribute, string>;

export const MODE_LABEL: Record<MatchMode, string> = {
  competitive: "Competitivo",
  premier: "Premier",
  unrated: "Sem classificação",
  swiftplay: "Swiftplay",
  deathmatch: "Deathmatch",
  other: "Outro",
};

export const MAPS = ["Abyss", "Ascent", "Bind", "Breeze", "Corrode", "Fracture", "Haven", "Icebox", "Lotus", "Pearl", "Split", "Sunset"];

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  trivial: "Trivial",
  easy: "Fácil",
  medium: "Média",
  hard: "Difícil",
  extreme: "Extrema",
};

export const KIND_LABEL: Record<QuestKind, string> = {
  main: "PRINCIPAL",
  side: "EXTRA",
  habit: "HÁBITO",
  special: "ESPECIAL",
  emergency: "URGENTE",
};

export const KIND_COLOR: Record<QuestKind, string> = {
  main: "var(--color-holo2)",
  side: "var(--color-muted)",
  habit: "var(--color-ok)",
  special: "var(--color-gold)",
  emergency: "var(--color-danger)",
};

export function formatDue(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return sameDay ? time : `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${time}`;
}

/** Número no formato brasileiro (74,6 em vez de 74.6). */
export function num(v: number | null | undefined): string {
  return v == null ? "—" : v.toLocaleString("pt-BR");
}
