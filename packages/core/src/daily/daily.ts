import type { Attribute } from "../attributes.ts";
import { DomainError } from "../errors.ts";
import type { IdGenerator } from "../ports.ts";
import type { ProgressionEvent } from "../progression/events.ts";
import { applyDailySoftCap, DEFAULT_REWARDS, type RewardConfig } from "../progression/rewards.ts";
import { addDays, weekdayOf, zonedTimeToUtc } from "../time.ts";
import {
  ACTIVITIES,
  ALTERNATIVES,
  LOAD_FACTOR,
  WEEK_PLAN,
  type ActivityCategory,
  type ActivityDef,
  type ActivityUnit,
  type DayLoad,
} from "./catalog.ts";

/* ───────────────────────── tipos ───────────────────────── */

export type DailyKind = "daily" | "penalty";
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

export function deadlineFor(gameDay: string, sleepMinutes: number, boundaryMinutes: number, timeZone: string): Date {
  const day = sleepMinutes <= boundaryMinutes ? addDays(gameDay, 1) : gameDay;
  return zonedTimeToUtc(day, sleepMinutes, timeZone);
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
    items,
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

/** Soma (ou desfaz, com delta negativo) progresso num item. Fecha a missão se tudo bater. */
export function logProgress(d: DailyQuest, itemId: string, delta: number, now: Date): DailyQuest {
  assertOpen(d, now);
  if (!Number.isFinite(delta) || delta === 0) throw new DomainError("invalid_delta", "Valor inválido");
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
  if (d.kind !== "daily") throw new DomainError("cannot_excuse_penalty", "Penalty Quest não pode ser dispensada");
  assertOpen(d, now);
  const r = reason.trim();
  if (!r) throw new DomainError("reason_required", "Diga o motivo em poucas palavras");
  return { ...d, status: "excused", excuseReason: r.slice(0, 200), updatedAt: now.toISOString() };
}

/* ───────────────────────── penalidade ───────────────────────── */

export type PenaltyLevel = 1 | 2 | 3;

export const PENALTY_RULES: Record<PenaltyLevel, { blockMinutes: number; apPct: number; extraDeathmatches: number }> = {
  1: { blockMinutes: 120, apPct: 0.05, extraDeathmatches: 1 },
  2: { blockMinutes: 240, apPct: 0.1, extraDeathmatches: 2 },
  // Teto de 10% do saldo: a perda máxima de uma penalidade é 10% do AP.
  3: { blockMinutes: 480, apPct: 0.1, extraDeathmatches: 3 },
};

export interface Penalty {
  id: string;
  playerId: string;
  level: PenaltyLevel;
  reason: string;
  sourceDailyId: string;
  startedAt: string;
  /** Fim do bloqueio de jogos (aplicado de verdade na Fase 4). */
  blockEndsAt: string;
  status: "active" | "resolved" | "expired";
  resolvedAt: string | null;
  penaltyQuestId: string | null;
  apLost: number;
}

/** Nível cresce com reincidência na semana, mas para em 3. */
export function penaltyLevelFor(penaltiesLast7Days: number): PenaltyLevel {
  return Math.min(3, penaltiesLast7Days + 1) as PenaltyLevel;
}

export function apLossFor(level: PenaltyLevel, apBalance: number): number {
  return Math.floor(apBalance * PENALTY_RULES[level].apPct);
}

/**
 * Penalty Quest: metade do que faltou da missão falhada (no máximo 5 itens)
 * + deathmatch só de headshot conforme o nível. Prazo: hoje. Sem ordem obrigatória.
 */
export function buildPenaltyQuest(input: {
  failed: DailyQuest;
  penaltyId: string;
  level: PenaltyLevel;
  gameDay: string;
  deadlineAt: Date;
  now: Date;
  ids: IdGenerator;
}): DailyQuest {
  const leftovers: DailyItem[] = input.failed.items
    .filter((i) => !itemDone(i))
    .slice(0, MAX_DAILY_ITEMS - 1)
    .map((i) => {
      const s = activeSpec(i);
      const half = Math.max(1, roundFor(s.unit, (s.target - i.progress) / 2));
      return { ...s, target: half, id: input.ids.next(), progress: 0, anchor: "Hoje, antes de jogar ranqueada", group: 0, alt: null, usingAlt: false };
    });
  const extra: DailyItem = {
    ...spec("dm_headshot", PENALTY_RULES[input.level].extraDeathmatches),
    id: input.ids.next(),
    progress: 0,
    anchor: "Agora",
    group: 0,
    alt: null,
    usingAlt: false,
  };
  const t = input.now.toISOString();
  return {
    id: input.ids.next(),
    playerId: input.failed.playerId,
    gameDay: input.gameDay,
    kind: "penalty",
    title: `Penalty Quest · nível ${input.level}`,
    status: "active",
    penalizable: true,
    sequential: false,
    deadlineAt: input.deadlineAt.toISOString(),
    items: [...leftovers, extra],
    createdAt: t,
    updatedAt: t,
    completedAt: null,
    excuseReason: null,
    penaltyId: input.penaltyId,
  };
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

/** TP extras em Mentalidade por fechar a cadeia inteira (consistência). */
export const DAILY_MIND_BONUS = 2;

export function dailyXp(d: Pick<DailyQuest, "kind" | "items">): number {
  return d.kind === "daily" ? 60 + 10 * d.items.length : 30;
}

/**
 * Recompensa só na conclusão total, como no anime.
 * Daily: 60 + 10 por item de XP, AP = 25% do XP, TP de cada item no atributo dele
 * e +2 TP em Mentalidade. Penalty Quest: 30 XP, sem AP, +1 TP em Mentalidade.
 */
export function planDailyRewardEvents(d: DailyQuest, ctx: DailyRewardContext): ProgressionEvent[] {
  if (d.status !== "completed") throw new DomainError("daily_not_completed", "Missão ainda não concluída");
  const cfg = ctx.rewards ?? DEFAULT_REWARDS;
  const xp = applyDailySoftCap(dailyXp(d), ctx.xpToday, cfg);
  const ap = d.kind === "daily" ? Math.round(xp * cfg.apRatio) : 0;

  const tp: Partial<Record<Attribute, number>> = {};
  const add = (a: Attribute, n: number) => {
    if (n > 0) tp[a] = (tp[a] ?? 0) + n;
  };
  if (d.kind === "daily") for (const i of d.items) add(activeSpec(i).attribute, activeSpec(i).tp);
  add("MIND", d.kind === "daily" ? DAILY_MIND_BONUS : 1);

  const key = `daily:${d.id}:completed`;
  const t = ctx.now.toISOString();
  const why = d.kind === "daily" ? `Daily Quest concluída (${d.gameDay})` : `Penalty Quest concluída (${d.gameDay})`;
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
