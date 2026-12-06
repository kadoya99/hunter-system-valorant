import type { Attribute } from "../attributes.ts";
import { DomainError } from "../errors.ts";
import type { IdGenerator } from "../ports.ts";
import type { ProgressionEvent } from "../progression/events.ts";
import { applyDailySoftCap, DEFAULT_REWARDS, type RewardConfig } from "../progression/rewards.ts";
import { addDays, weekdayOf, zonedTimeToUtc } from "../time.ts";
import {
  ACTIVITIES,
  ALTERNATIVES,
  kovaaksFor,
  LOAD_FACTOR,
  WEEK_PLAN,
  type ActivityCategory,
  type ActivityDef,
  type ActivityUnit,
  type DayLoad,
} from "./catalog.ts";

/* ───────────────────────── tipos ───────────────────────── */

/**
 * daily = aquecimento obrigatório (cadeia). kovaaks = tarefa do Kovaaks, livre desde a virada das 06:00.
 * penalty só existe no histórico de versões antigas: a Penalty Zone saiu na 0.3.0.
 */
export type DailyKind = "daily" | "kovaaks" | "penalty";
export type DailyStatus = "active" | "completed" | "failed" | "excused";

export interface ItemSpec {
  code: string;
  label: string;
  unit: ActivityUnit;
  attribute: Attribute;
  category: ActivityCategory;
  target: number;
  /** Pontos de treino no atributo quando a Daily é concluída. */
  tp: number;
}

export interface DailyItem extends ItemSpec {
  id: string;
  progress: number;
  anchor: string;
  /** Missão da cadeia a que o item pertence (0 = fora da cadeia). */
  group: number;
  alt: ItemSpec | null;
  usingAlt: boolean;
}

export interface DailyQuest {
  id: string;
  playerId: string;
  gameDay: string;
  kind: DailyKind;
  title: string;
  status: DailyStatus;
  /** Falhar gera penalidade? O dia da calibração não gera. */
  penalizable: boolean;
  /** Cada item só libera depois que o anterior estiver completo. */
  sequential: boolean;
  deadlineAt: string;
  /** Antes disso não aceita progresso (Kovaaks: 19:00). null = livre desde o início do dia. */
  unlockAt: string | null;
  items: DailyItem[];
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  excuseReason: string | null;
  /** Na Penalty Quest: a penalidade que ela encerra. */
  penaltyId: string | null;
}

/** Meta atual de cada atividade (código → meta). */
export type Levels = Record<string, number>;

export const MAX_DAILY_ITEMS = 6;

/* ───────────────────────── metas e progressão ───────────────────────── */

export function roundFor(_unit: ActivityUnit, v: number): number {
  return Math.round(v);
}

function def(code: string): ActivityDef {
  const d = ACTIVITIES[code];
  if (!d) throw new DomainError("unknown_activity", `Atividade desconhecida: ${code}`);
  return d;
}

/**
 * Metas iniciais a partir da linha de base. Começa abaixo do máximo de
 * propósito: o objetivo das primeiras semanas é criar o hábito, não testar limite.
 */
export function initialLevels(baseline: Partial<Record<string, number | null>>): Levels {
  const levels: Levels = {};
  for (const a of Object.values(ACTIVITIES)) {
    const b = baseline[a.code];
    const start = b != null && b > 0 ? roundFor(a.unit, b * a.startRatio) : a.defaultStart;
    levels[a.code] = Math.min(a.goal, Math.max(a.min, start));
  }
  return levels;
}

export type WeekVerdict = "up" | "hold" | "down";

export interface WeekEvaluation {
  completed: number;
  excused: number;
  failed: number;
  verdict: WeekVerdict;
}

/** ≥5 dias completos sobe, 3–4 mantém, ≤2 desce. Dia de doença não pesa contra. */
export function evaluateWeek(dailies: readonly DailyQuest[]): WeekEvaluation {
  const own = dailies.filter((d) => d.kind === "daily");
  const completed = own.filter((d) => d.status === "completed").length;
  const excused = own.filter((d) => d.status === "excused").length;
  const failed = own.filter((d) => d.status === "failed").length;
  const verdict: WeekVerdict = completed >= 5 ? "up" : completed + excused >= 3 ? "hold" : "down";
  return { completed, excused, failed, verdict };
}

export function adjustLevels(levels: Levels, verdict: WeekVerdict): Levels {
  if (verdict === "hold") return { ...levels };
  const out: Levels = {};
  for (const [code, cur] of Object.entries(levels)) {
    const a = ACTIVITIES[code];
    if (!a) {
      out[code] = cur;
      continue;
    }
    out[code] =
      verdict === "up"
        ? Math.min(a.goal, Math.max(roundFor(a.unit, cur + a.minIncrement), roundFor(a.unit, cur * a.growth)))
        : Math.max(a.min, roundFor(a.unit, cur * 0.9));
  }
  return out;
}

export function targetFor(code: string, levels: Levels, load: DayLoad): number {
  const a = def(code);
  const base = levels[code] ?? a.defaultStart;
  return Math.max(a.min, roundFor(a.unit, base * LOAD_FACTOR[load][a.category]));
}

/* ───────────────────────── montagem ───────────────────────── */

function spec(code: string, target: number): ItemSpec {
  const a = def(code);
  return { code, label: a.label, unit: a.unit, attribute: a.attribute, category: a.category, target, tp: a.tp };
}

/** O dia do jogo vira às 06:00 para todo mundo (pedido de 2026-12-02). */
export const DAY_RESET_MINUTES = 6 * 60;

/** Sem horário limite dentro do dia: a missão vale até o reset das 06:00 do dia seguinte. */
export function deadlineFor(gameDay: string, timeZone: string): Date {
  return zonedTimeToUtc(addDays(gameDay, 1), DAY_RESET_MINUTES, timeZone);
}

export interface BuildDailyInput {
  playerId: string;
  gameDay: string;
  deadlineAt: Date;
  now: Date;
  levels: Levels;
  penalizable: boolean;
  ids: IdGenerator;
}

export function buildDaily(input: BuildDailyInput): DailyQuest {
  const plan = WEEK_PLAN[weekdayOf(input.gameDay)]!;
  const id = input.ids.next();
  const items: DailyItem[] = plan.items.slice(0, MAX_DAILY_ITEMS).map((p) => {
    const main = spec(p.code, targetFor(p.code, input.levels, plan.load));
    const altCode = p.alt ?? ALTERNATIVES[p.code] ?? null;
    return {
      ...main,
      id: input.ids.next(),
      progress: 0,
      anchor: p.anchor,
      group: p.group,
      alt: altCode ? spec(altCode, targetFor(altCode, input.levels, plan.load)) : null,
      usingAlt: false,
    };
  });
  const t = input.now.toISOString();
  return {
    id,
    playerId: input.playerId,
    gameDay: input.gameDay,
    kind: "daily",
    title: plan.title,
    status: "active",
    penalizable: input.penalizable,
    sequential: plan.sequential,
    deadlineAt: input.deadlineAt.toISOString(),
    unlockAt: null,
    items,
    createdAt: t,
    updatedAt: t,
    completedAt: null,
    excuseReason: null,
    penaltyId: null,
  };
}

/** Tarefa obrigatória do Kovaaks do dia: um treino do rodízio, livre desde a virada das 06:00. */
export function buildKovaaks(input: Omit<BuildDailyInput, "levels"> & { levels?: Levels }): DailyQuest {
  const { cycleDay, code } = kovaaksFor(input.gameDay);
  const main = spec(code, targetFor(code, input.levels ?? {}, "normal"));
  const t = input.now.toISOString();
  return {
    id: input.ids.next(),
    playerId: input.playerId,
    gameDay: input.gameDay,
    kind: "kovaaks",
    title: `Kovaaks · dia ${cycleDay} de 4`,
    status: "active",
    penalizable: input.penalizable,
    sequential: false,
    deadlineAt: input.deadlineAt.toISOString(),
    unlockAt: null,
    items: [{ ...main, id: input.ids.next(), progress: 0, anchor: "Até as 06:00", group: 0, alt: null, usingAlt: false }],
    createdAt: t,
    updatedAt: t,
    completedAt: null,
    excuseReason: null,
    penaltyId: null,
  };
}

/* ───────────────────────── progresso ───────────────────────── */

export function activeSpec(item: DailyItem): ItemSpec {
  return item.usingAlt && item.alt ? item.alt : item;
}

export function itemDone(item: DailyItem): boolean {
  return item.progress >= activeSpec(item).target;
}

export function isDailyDone(d: DailyQuest): boolean {
  return d.items.length > 0 && d.items.every(itemDone);
}

function assertOpen(d: DailyQuest, now: Date): void {
  if (d.status !== "active") throw new DomainError("daily_closed", "Esta missão já foi encerrada");
  if (now.getTime() >= Date.parse(d.deadlineAt)) throw new DomainError("daily_expired", "O prazo desta missão já terminou");
}

/** A missão já liberou? Nenhuma missão nova tem `unlockAt` desde a 0.4.0. */
export function isUnlocked(d: Pick<DailyQuest, "unlockAt">, now: Date): boolean {
  return !d.unlockAt || now.getTime() >= Date.parse(d.unlockAt);
}

/** Soma (ou desfaz, com delta negativo) progresso num item. Fecha a missão se tudo bater. */
export function logProgress(d: DailyQuest, itemId: string, delta: number, now: Date): DailyQuest {
  assertOpen(d, now);
  if (!Number.isFinite(delta) || delta === 0) throw new DomainError("invalid_delta", "Valor inválido");
  if (!isUnlocked(d, now)) throw new DomainError("not_unlocked_yet", "Esta missão ainda não liberou");
  const idx = d.items.findIndex((i) => i.id === itemId);
  const item = d.items[idx];
  if (!item) throw new DomainError("item_not_found", "Item não encontrado");
  if (d.sequential) {
    const blocker = d.items.slice(0, idx).find((i) => !itemDone(i));
    if (blocker) throw new DomainError("item_locked", `Termine antes: ${activeSpec(blocker).label}`);
    if (delta < 0 && d.items.slice(idx + 1).some((i) => i.progress > 0)) {
      throw new DomainError("item_locked", "Desfaça primeiro o item seguinte da cadeia");
    }
  }
  const unit = activeSpec(item).unit;
  const progress = Math.max(0, roundFor(unit, item.progress + delta));
  const t = now.toISOString();
  const next: DailyQuest = {
    ...d,
    updatedAt: t,
    items: d.items.map((i) => (i.id === itemId ? { ...i, progress } : i)),
  };
  return isDailyDone(next) ? { ...next, status: "completed", completedAt: t } : next;
}

/** Troca para a alternativa do item. Só antes de começar. */
export function toggleAlt(d: DailyQuest, itemId: string, now: Date): DailyQuest {
  assertOpen(d, now);
  const item = d.items.find((i) => i.id === itemId);
  if (!item) throw new DomainError("item_not_found", "Item não encontrado");
  if (!item.alt) throw new DomainError("no_alt", "Este item não tem alternativa");
  if (item.progress > 0) throw new DomainError("alt_after_start", "Zere o progresso antes de trocar o exercício");
  return {
    ...d,
    updatedAt: now.toISOString(),
    items: d.items.map((i) => (i.id === itemId ? { ...i, usingAlt: !i.usingAlt } : i)),
  };
}

export function failDaily(d: DailyQuest, now: Date): DailyQuest {
  if (d.status !== "active") return d;
  return { ...d, status: "failed", updatedAt: now.toISOString() };
}

/** "Estou doente / com dor": encerra sem penalidade e sem recompensa. Fica no histórico. */
export function excuseDaily(d: DailyQuest, reason: string, now: Date): DailyQuest {
  if (d.kind === "penalty") throw new DomainError("cannot_excuse_penalty", "Penalty Quest não pode ser dispensada");
  assertOpen(d, now);
  const r = reason.trim();
  if (!r) throw new DomainError("reason_required", "Diga o motivo em poucas palavras");
  return { ...d, status: "excused", excuseReason: r.slice(0, 200), updatedAt: now.toISOString() };
}

/* ───────────────────────── falha ───────────────────────── */

/**
 * Penalidade antiga (Penalty Zone). Não é mais criada desde a 0.3.0; o tipo
 * fica porque o histórico e o banco ainda guardam as de versões anteriores.
 */
export type PenaltyLevel = 1 | 2 | 3;

export interface Penalty {
  id: string;
  playerId: string;
  level: PenaltyLevel;
  reason: string;
  sourceDailyId: string;
  startedAt: string;
  blockEndsAt: string;
  status: "active" | "resolved" | "expired";
  resolvedAt: string | null;
  penaltyQuestId: string | null;
  apLost: number;
}

/** TP descontados em cada atributo que a missão falhada iria subir. */
export const FAIL_TP_LOSS = 1;

/** AP que a missão daria se fosse concluída (sem teto diário). É o que se perde ao falhar. */
export function dailyAp(d: Pick<DailyQuest, "kind" | "items">, cfg: RewardConfig = DEFAULT_REWARDS): number {
  return Math.round(dailyXp(d) * cfg.apRatio);
}

/** Atributos dos itens que ficaram sem concluir, sem repetir. */
export function failedAttributes(d: Pick<DailyQuest, "items">): Attribute[] {
  return [...new Set(d.items.filter((i) => !itemDone(i)).map((i) => activeSpec(i).attribute))];
}

export interface FailureContext {
  now: Date;
  gameDay: string;
  apBalance: number;
  training: Partial<Record<Attribute, number>>;
  deviceId: string;
  ids: IdGenerator;
  hlc: () => string;
  ruleVersion: number;
  rewards?: RewardConfig;
}

/**
 * Falhou o prazo: perde o AP que a missão daria e 1 TP em cada atributo
 * dos itens que ficaram sem concluir. Nada fica negativo: o desconto para
 * no saldo que existe. Atributo nunca desce.
 */
export function planFailureEvents(d: DailyQuest, ctx: FailureContext): ProgressionEvent[] {
  if (d.status !== "failed") throw new DomainError("daily_not_failed", "Missão não falhou");
  if (!d.penalizable || d.kind === "penalty") return [];
  const ap = Math.min(dailyAp(d, ctx.rewards), Math.max(0, ctx.apBalance));
  const name = d.kind === "kovaaks" ? "Kovaaks" : "Aquecimento";
  const base_ = {
    playerId: d.playerId, sourceType: "system" as const, sourceId: d.id, occurredAt: ctx.now.toISOString(),
    gameDay: ctx.gameDay, deviceId: ctx.deviceId, ruleVersion: ctx.ruleVersion,
    reason: `${name} não concluído (${d.gameDay})`,
  };
  const events: ProgressionEvent[] = [];
  const key = `daily:${d.id}:failed`;
  if (ap > 0) events.push({ ...base_, type: "ap_spent", amount: ap, attribute: null, idempotencyKey: `${key}:ap`, id: ctx.ids.next(), hlc: ctx.hlc() });
  for (const a of failedAttributes(d)) {
    const loss = Math.min(FAIL_TP_LOSS, ctx.training[a] ?? 0);
    if (loss > 0) events.push({ ...base_, type: "train_spent", amount: loss, attribute: a, idempotencyKey: `${key}:train:${a}`, id: ctx.ids.next(), hlc: ctx.hlc() });
  }
  return events;
}

/* ───────────────────────── sequência ───────────────────────── */

export type DayMark = "done" | "failed" | "excused" | "today" | "none";

export interface StreakView {
  kind: "daily" | "kovaaks";
  streak: number;
  best: number;
  /** A última missão fechada falhou (ou ficou um dia sem missão): a sequência quebrou. */
  broken: boolean;
  totalDone: number;
  /** Últimos N dias, do mais antigo para hoje. */
  days: { day: string; mark: DayMark }[];
}

/**
 * Como no Hunter System original: concluída soma; dia de recuperação não
 * soma nem quebra; falha quebra; dia sem missão também quebra.
 * A missão de hoje ainda aberta não quebra.
 */
export function streakOf(dailies: readonly DailyQuest[], kind: "daily" | "kovaaks", today: string): { streak: number; best: number; broken: boolean } {
  const own = dailies.filter((d) => d.kind === kind).sort((a, b) => a.gameDay.localeCompare(b.gameDay));
  let run = 0;
  let best = 0;
  let broken = false;
  let prevDay: string | null = null;
  for (const d of own) {
    if (prevDay && addDays(prevDay, 1) !== d.gameDay && d.status !== "excused") {
      run = 0;
      broken = true;
    }
    if (d.status === "completed") {
      run++;
      broken = false;
    } else if (d.status === "failed" || (d.status === "active" && d.gameDay !== today)) {
      run = 0;
      broken = true;
    }
    best = Math.max(best, run);
    prevDay = d.gameDay;
  }
  return { streak: run, best, broken };
}

export function streakView(dailies: readonly DailyQuest[], kind: "daily" | "kovaaks", today: string, span = 28): StreakView {
  const byDay = new Map(dailies.filter((d) => d.kind === kind).map((d) => [d.gameDay, d]));
  const days: StreakView["days"] = [];
  for (let i = span - 1; i >= 0; i--) {
    const day = addDays(today, -i);
    const d = byDay.get(day);
    let mark: DayMark = "none";
    if (d?.status === "completed") mark = "done";
    else if (d?.status === "failed") mark = "failed";
    else if (d?.status === "excused") mark = "excused";
    else if (day === today) mark = "today";
    days.push({ day, mark });
  }
  const { streak, best, broken } = streakOf(dailies, kind, today);
  return { kind, streak, best, broken, totalDone: [...byDay.values()].filter((d) => d.status === "completed").length, days };
}

/* ───────────────────────── recompensa ───────────────────────── */

export interface DailyRewardContext {
  now: Date;
  gameDay: string;
  xpToday: number;
  deviceId: string;
  ids: IdGenerator;
  hlc: () => string;
  ruleVersion: number;
  rewards?: RewardConfig;
}

/** XP da tarefa do Kovaaks concluída (AP = 25%: 10). */
export const KOVAAKS_XP = 40;

/** TP extras em Mentalidade por fechar a cadeia inteira (consistência). */
export const DAILY_MIND_BONUS = 2;

export function dailyXp(d: Pick<DailyQuest, "kind" | "items">): number {
  if (d.kind === "daily") return 60 + 10 * d.items.length;
  return d.kind === "kovaaks" ? KOVAAKS_XP : 30;
}

/**
 * Recompensa só na conclusão total, como no anime.
 * Daily: 60 + 10 por item de XP, AP = 25% do XP, TP de cada item no atributo dele
 * e +2 TP em Mentalidade. Kovaaks: 40 XP, 10 AP e o TP do treino do dia.
 */
export function planDailyRewardEvents(d: DailyQuest, ctx: DailyRewardContext): ProgressionEvent[] {
  if (d.status !== "completed") throw new DomainError("daily_not_completed", "Missão ainda não concluída");
  const cfg = ctx.rewards ?? DEFAULT_REWARDS;
  const xp = applyDailySoftCap(dailyXp(d), ctx.xpToday, cfg);
  const ap = d.kind === "penalty" ? 0 : Math.round(xp * cfg.apRatio);

  const tp: Partial<Record<Attribute, number>> = {};
  const add = (a: Attribute, n: number) => {
    if (n > 0) tp[a] = (tp[a] ?? 0) + n;
  };
  if (d.kind !== "penalty") for (const i of d.items) add(activeSpec(i).attribute, activeSpec(i).tp);
  if (d.kind === "daily") add("MIND", DAILY_MIND_BONUS);
  if (d.kind === "penalty") add("MIND", 1);

  const key = `daily:${d.id}:completed`;
  const t = ctx.now.toISOString();
  const why = { daily: `Aquecimento concluído (${d.gameDay})`, kovaaks: `Kovaaks concluído (${d.gameDay})`, penalty: `Penalty Quest concluída (${d.gameDay})` }[d.kind];
  const base_ = {
    playerId: d.playerId, sourceType: "quest" as const, sourceId: d.id, occurredAt: t,
    gameDay: ctx.gameDay, deviceId: ctx.deviceId, ruleVersion: ctx.ruleVersion, reason: why,
  };
  const events: ProgressionEvent[] = [];
  const push = (type: ProgressionEvent["type"], amount: number, attribute: Attribute | null, suffix: string) =>
    events.push({ ...base_, type, amount, attribute, idempotencyKey: `${key}:${suffix}`, id: ctx.ids.next(), hlc: ctx.hlc() });
  if (xp > 0) push("xp_granted", xp, null, "xp");
  if (ap > 0) push("ap_granted", ap, null, "ap");
  for (const [a, n] of Object.entries(tp) as [Attribute, number][]) push("train_granted", n, a, `train:${a}`);
  return events;
}
