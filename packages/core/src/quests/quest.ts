import { isAttribute, type Attribute } from "../attributes.ts";
import { DomainError } from "../errors.ts";
import type { IdGenerator } from "../ports.ts";
import type { ProgressionEvent } from "../progression/events.ts";
import { computeQuestReward, DIFFICULTIES, DEFAULT_REWARDS, type Difficulty, type RewardConfig } from "../progression/rewards.ts";

export const QUEST_KINDS = ["main", "side", "habit", "special", "emergency"] as const;
export type QuestKind = (typeof QUEST_KINDS)[number];

export type QuestStatus = "available" | "in_progress" | "completed" | "failed" | "expired" | "recovery_required";

export type QuestOrigin = "user" | "system" | "ai";

export interface QuestStep {
  id: string;
  questId: string;
  ord: number;
  title: string;
  doneAt: string | null;
}

export interface Quest {
  id: string;
  playerId: string;
  kind: QuestKind;
  title: string;
  description: string;
  category: string;
  attribute: Attribute;
  secondaryAttribute: Attribute | null;
  difficulty: Difficulty;
  estMinutes: number | null;
  dueAt: string | null;
  /** 1 = mais alta, 3 = mais baixa. */
  priority: 1 | 2 | 3;
  status: QuestStatus;
  /** Obrigatória. Contrato de penalidade só entra na Fase 3. */
  mandatory: boolean;
  origin: QuestOrigin;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  steps: QuestStep[];
}

export interface NewQuestInput {
  playerId: string;
  title: string;
  kind?: QuestKind;
  description?: string;
  category?: string;
  attribute: Attribute;
  secondaryAttribute?: Attribute | null;
  difficulty?: Difficulty;
  estMinutes?: number | null;
  dueAt?: string | null;
  priority?: 1 | 2 | 3;
  mandatory?: boolean;
  origin?: QuestOrigin;
  steps?: string[];
}

export const MAX_TITLE = 120;
export const MAX_STEPS = 12;

export function createQuest(input: NewQuestInput, deps: { now: Date; ids: IdGenerator }): Quest {
  const title = input.title.trim();
  if (!title) throw new DomainError("title_required", "A quest precisa de um nome");
  if (title.length > MAX_TITLE) throw new DomainError("title_too_long", `Nome com mais de ${MAX_TITLE} caracteres`);
  if (!isAttribute(input.attribute)) throw new DomainError("invalid_attribute", `Atributo inválido: ${input.attribute}`);
  if (input.secondaryAttribute && !isAttribute(input.secondaryAttribute)) {
    throw new DomainError("invalid_attribute", `Atributo inválido: ${input.secondaryAttribute}`);
  }
  const difficulty = input.difficulty ?? "easy";
  if (!DIFFICULTIES.includes(difficulty)) throw new DomainError("invalid_difficulty", `Dificuldade inválida: ${difficulty}`);
  const kind = input.kind ?? "side";
  if (!QUEST_KINDS.includes(kind)) throw new DomainError("invalid_kind", `Tipo inválido: ${kind}`);
  if (input.estMinutes != null && (!Number.isInteger(input.estMinutes) || input.estMinutes <= 0)) {
    throw new DomainError("invalid_estimate", "Tempo estimado deve ser um número inteiro de minutos maior que zero");
  }
  if (input.dueAt != null && Number.isNaN(Date.parse(input.dueAt))) {
    throw new DomainError("invalid_due", "Prazo inválido");
  }
  if (input.mandatory && !input.dueAt) {
    throw new DomainError("mandatory_needs_due", "Quest obrigatória precisa de prazo");
  }
  const steps = (input.steps ?? []).map((s) => s.trim()).filter(Boolean);
  if (steps.length > MAX_STEPS) throw new DomainError("too_many_steps", `Máximo de ${MAX_STEPS} etapas`);

  const id = deps.ids.next();
  const now = deps.now.toISOString();
  return {
    id,
    playerId: input.playerId,
    kind,
    title,
    description: input.description?.trim() ?? "",
    category: input.category?.trim() || "geral",
    attribute: input.attribute,
    secondaryAttribute: input.secondaryAttribute ?? null,
    difficulty,
    estMinutes: input.estMinutes ?? null,
    dueAt: input.dueAt ? new Date(input.dueAt).toISOString() : null,
    priority: input.priority ?? 2,
    status: "available",
    mandatory: input.mandatory ?? false,
    origin: input.origin ?? "user",
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    completedAt: null,
    steps: steps.map((title, ord) => ({ id: deps.ids.next(), questId: id, ord, title, doneAt: null })),
  };
}

const OPEN: QuestStatus[] = ["available", "in_progress"];

export function isOpen(q: Quest): boolean {
  return OPEN.includes(q.status);
}

export function startQuest(q: Quest, now: Date): Quest {
  if (q.status === "in_progress") return q;
  if (q.status !== "available") throw new DomainError("not_startable", `Quest não pode ser iniciada no status ${q.status}`);
  const t = now.toISOString();
  return { ...q, status: "in_progress", startedAt: t, updatedAt: t };
}

/** Marca uma etapa. Começar uma etapa também coloca a quest em andamento. */
export function completeStep(q: Quest, stepId: string, now: Date): Quest {
  if (!isOpen(q)) throw new DomainError("quest_closed", "Quest já encerrada");
  const step = q.steps.find((s) => s.id === stepId);
  if (!step) throw new DomainError("step_not_found", "Etapa não encontrada");
  if (step.doneAt) return q;
  const t = now.toISOString();
  return {
    ...q,
    status: "in_progress",
    startedAt: q.startedAt ?? t,
    updatedAt: t,
    steps: q.steps.map((s) => (s.id === stepId ? { ...s, doneAt: t } : s)),
  };
}

/** A próxima etapa pendente, que o dashboard mostra como "próxima ação". */
export function nextStep(q: Quest): QuestStep | null {
  return q.steps.find((s) => !s.doneAt) ?? null;
}

export interface CompletionContext {
  now: Date;
  gameDay: string;
  xpToday: number;
  deviceId: string;
  ids: IdGenerator;
  hlc: () => string;
  ruleVersion: number;
  rewards?: RewardConfig;
}

export interface CompletionPlan {
  quest: Quest;
  events: ProgressionEvent[];
}

/**
 * Função pura: calcula o novo estado da quest e os eventos do ledger.
 * Quem grava (em transação) é o serviço de aplicação.
 * Etapas pendentes são marcadas como feitas junto: concluir a quest
 * significa que você terminou o que importava.
 */
export function planQuestCompletion(q: Quest, ctx: CompletionContext): CompletionPlan {
  if (q.status === "completed") throw new DomainError("already_completed", "Quest já concluída");
  if (!isOpen(q)) throw new DomainError("quest_closed", `Quest não pode ser concluída no status ${q.status}`);

  const reward = computeQuestReward(
    {
      difficulty: q.difficulty,
      attribute: q.attribute,
      secondaryAttribute: q.secondaryAttribute,
      xpAlreadyToday: ctx.xpToday,
    },
    ctx.rewards ?? DEFAULT_REWARDS,
  );

  const t = ctx.now.toISOString();
  const base = {
    playerId: q.playerId,
    sourceType: "quest" as const,
    sourceId: q.id,
    occurredAt: t,
    gameDay: ctx.gameDay,
    deviceId: ctx.deviceId,
    ruleVersion: ctx.ruleVersion,
  };
  const key = `quest:${q.id}:completed`;
  const events: ProgressionEvent[] = [];
  const push = (e: Omit<ProgressionEvent, keyof typeof base | "id" | "hlc">) =>
    events.push({ ...base, ...e, id: ctx.ids.next(), hlc: ctx.hlc() });

  const why = `Missão concluída: ${q.title}`;
  if (reward.xp > 0) push({ type: "xp_granted", amount: reward.xp, attribute: null, idempotencyKey: `${key}:xp`, reason: why });
  if (reward.ap > 0) push({ type: "ap_granted", amount: reward.ap, attribute: null, idempotencyKey: `${key}:ap`, reason: why });
  for (const [attr, pts] of Object.entries(reward.training) as [Attribute, number][]) {
    push({ type: "train_granted", amount: pts, attribute: attr, idempotencyKey: `${key}:train:${attr}`, reason: why });
  }

  const quest: Quest = {
    ...q,
    status: "completed",
    startedAt: q.startedAt ?? t,
    completedAt: t,
    updatedAt: t,
    steps: q.steps.map((s) => (s.doneAt ? s : { ...s, doneAt: t })),
  };
  return { quest, events };
}

/**
 * Escolhe a próxima missão recomendada:
 * 1. a que já está em andamento;
 * 2. a com prazo mais próximo;
 * 3. a de maior prioridade;
 * 4. Main antes das outras;
 * 5. a mais antiga.
 */
export function selectNextQuest(quests: readonly Quest[]): Quest | null {
  const open = quests.filter(isOpen);
  if (open.length === 0) return null;
  const kindRank = (k: QuestKind) => (k === "main" ? 0 : k === "emergency" ? 1 : 2);
  return [...open].sort((a, b) => {
    if (a.status !== b.status) return a.status === "in_progress" ? -1 : 1;
    const da = a.dueAt ? Date.parse(a.dueAt) : Infinity;
    const db = b.dueAt ? Date.parse(b.dueAt) : Infinity;
    if (da !== db) return da - db;
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (kindRank(a.kind) !== kindRank(b.kind)) return kindRank(a.kind) - kindRank(b.kind);
    return a.createdAt.localeCompare(b.createdAt);
  })[0]!;
}
