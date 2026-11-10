import { DomainError } from "../errors.ts";
import type { ProgressionEvent } from "../progression/events.ts";
import { RANKS, type Rank } from "../progression/ranks.ts";
import type { Penalty } from "../daily/daily.ts";

/**
 * Reward Shop (Fase 5). Regras puras: a UI só mostra o que sai daqui.
 * Regras da economia de AP (loja, preços sugeridos, inflação e bloqueio por penalidade).
 */

export type RewardCategoryKind = "leisure" | "gaming" | "shopping" | "experience" | "hobby" | "premium" | "mystery" | "essential";
export type RewardTier = "small" | "mid" | "premium";
export type TransactionStatus = "purchased" | "redeemed" | "expired" | "refunded";

export interface RewardCategory {
  id: string;
  name: string;
  kind: RewardCategoryKind;
}

export interface Reward {
  id: string;
  playerId: string;
  categoryId: string;
  name: string;
  description: string | null;
  costAp: number;
  tier: RewardTier;
  minRank: Rank;
  /** Horas para usar depois de comprar. null = não vence. */
  validHours: number | null;
  /** Quantas vezes ainda pode ser comprada. null = sem limite. */
  stock: number | null;
  /** Horas entre uma compra e outra. null = sem espera. */
  cooldownHours: number | null;
  /** Minutos de jogo liberados no Guard (Fase 4). Hoje só fica registrado. */
  gamingUnlockMinutes: number | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RewardTransaction {
  id: string;
  playerId: string;
  rewardId: string;
  /** Nome no momento da compra: o histórico não muda se a recompensa for editada. */
  rewardName: string;
  costAp: number;
  idempotencyKey: string;
  status: TransactionStatus;
  purchasedAt: string;
  redeemedAt: string | null;
  expiresAt: string | null;
  refundedAt: string | null;
}

/* ───────────────────────── preço sugerido e economia ───────────────────────── */

/** Dias de AP que cada tier custa (seção 10 da arquitetura). */
export const TIER_DAYS: Record<RewardTier, number> = { small: 3, mid: 21, premium: 120 };

/**
 * AP de um dia com a Daily completa: Daily de 4 itens dá 100 XP e AP é XP/4.
 * Serve só até existirem 4 semanas de dados reais.
 */
export const FALLBACK_AP_PER_DAY = 25;
const WEEKS_FOR_REAL_AVERAGE = 4;

export interface ApEconomy {
  /** Mediana das últimas 4 semanas, ou estimativa se ainda não há dados. */
  apPerWeek: number;
  apPerDay: number;
  /** true enquanto não houver 4 semanas de histórico. */
  estimated: boolean;
}

/**
 * ap_semanal_medio = mediana dos últimos 4 blocos de 7 dias.
 * Conta só AP ganho em quests e Dailies; estorno de compra não é ganho.
 */
export function apEconomy(events: readonly ProgressionEvent[], now: Date, firstEventAt: string | null): ApEconomy {
  const ageDays = firstEventAt ? (now.getTime() - Date.parse(firstEventAt)) / 86_400_000 : 0;
  if (ageDays < WEEKS_FOR_REAL_AVERAGE * 7) {
    return { apPerWeek: FALLBACK_AP_PER_DAY * 7, apPerDay: FALLBACK_AP_PER_DAY, estimated: true };
  }
  const weeks = [0, 0, 0, 0];
  for (const e of events) {
    if (e.type !== "ap_granted" || e.sourceType === "reward") continue;
    const ago = (now.getTime() - Date.parse(e.occurredAt)) / 86_400_000;
    const block = Math.floor(ago / 7);
    if (block >= 0 && block < WEEKS_FOR_REAL_AVERAGE) weeks[block]! += e.amount;
  }
  const sorted = [...weeks].sort((a, b) => a - b);
  const apPerWeek = Math.round((sorted[1]! + sorted[2]!) / 2);
  return { apPerWeek, apPerDay: apPerWeek / 7, estimated: false };
}

export function suggestedPrice(tier: RewardTier, apPerDay: number): number {
  return Math.max(1, Math.round(TIER_DAYS[tier] * apPerDay));
}

/** Dias até conseguir comprar. 0 = já dá. null = sem ganho de AP para estimar. */
export function daysToAfford(cost: number, balance: number, apPerDay: number): number | null {
  if (balance >= cost) return 0;
  if (apPerDay <= 0) return null;
  return Math.ceil((cost - balance) / apPerDay);
}

/** "Você está acumulando AP sem gastar": saldo > 6 semanas de ganho. */
export function inflationAlert(balance: number, apPerWeek: number): boolean {
  return apPerWeek > 0 && balance > 6 * apPerWeek;
}

/** Preço longe demais do alvo do tier: mais que o dobro dos dias previstos. */
export function tooExpensiveAlert(reward: Pick<Reward, "costAp" | "tier">, apPerDay: number): boolean {
  return apPerDay > 0 && reward.costAp / apPerDay > 2 * TIER_DAYS[reward.tier];
}

/* ───────────────────────── cadastro ───────────────────────── */

/**
 * Coisas que nunca viram recompensa (seção 10): necessidade básica não se
 * compra com AP. Comparação sem acento e por palavra inteira.
 */
export const ESSENTIAL_TERMS = [
  "sono", "dormir", "cochilo", "refeicao", "almoco", "jantar", "cafe da manha", "agua", "beber agua",
  "banho", "higiene", "escovar", "medico", "consulta", "remedio", "medicamento", "terapia", "descanso", "descansar",
];

function normalize(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function looksEssential(text: string): string | null {
  const t = ` ${normalize(text).replace(/[^a-z0-9]+/g, " ")} `;
  return ESSENTIAL_TERMS.find((term) => t.includes(` ${term} `)) ?? null;
}

export interface NewRewardInput {
  categoryId: string;
  name: string;
  description?: string | null;
  costAp: number;
  tier: RewardTier;
  minRank?: Rank;
  validHours?: number | null;
  stock?: number | null;
  cooldownHours?: number | null;
  gamingUnlockMinutes?: number | null;
}

export const MAX_REWARD_COST = 100_000;

function optionalInt(v: number | null | undefined, field: string, min: number): number | null {
  if (v == null) return null;
  if (!Number.isInteger(v) || v < min) throw new DomainError("invalid_reward", `${field} precisa ser um número inteiro a partir de ${min}`);
  return v;
}

/** Valida e monta. Lança DomainError com mensagem pronta para a tela. */
export function createReward(
  input: NewRewardInput,
  category: RewardCategory | null,
  ctx: { id: string; playerId: string; now: Date },
): Reward {
  if (!category) throw new DomainError("category_not_found", "Categoria não encontrada");
  const name = input.name.trim();
  if (!name) throw new DomainError("invalid_reward", "Dê um nome para a recompensa");
  if (name.length > 60) throw new DomainError("invalid_reward", "Nome com mais de 60 caracteres");
  const description = input.description?.trim() || null;
  if (description && description.length > 200) throw new DomainError("invalid_reward", "Descrição com mais de 200 caracteres");

  if (category.kind === "essential") {
    throw new DomainError("essential_reward", "Necessidades básicas não entram na loja. Elas não dependem de AP.");
  }
  const term = looksEssential(`${name} ${description ?? ""}`);
  if (term) {
    throw new DomainError("essential_reward", `"${term}" é necessidade básica e não entra na loja. Isso você faz sem precisar ganhar.`);
  }

  if (!Number.isInteger(input.costAp) || input.costAp < 1 || input.costAp > MAX_REWARD_COST) {
    throw new DomainError("invalid_reward", `O preço precisa ser um número inteiro entre 1 e ${MAX_REWARD_COST} AP`);
  }
  if (!(input.tier in TIER_DAYS)) throw new DomainError("invalid_reward", "Tier inválido");
  const minRank = input.minRank ?? "E";
  if (!RANKS.includes(minRank)) throw new DomainError("invalid_reward", "Rank inválido");

  const gaming = optionalInt(input.gamingUnlockMinutes, "Minutos de jogo", 1);
  const t = ctx.now.toISOString();
  return {
    id: ctx.id,
    playerId: ctx.playerId,
    categoryId: category.id,
    name,
    description,
    costAp: input.costAp,
    tier: input.tier,
    minRank,
    validHours: optionalInt(input.validHours, "Validade", 1),
    stock: optionalInt(input.stock, "Estoque", 0),
    cooldownHours: optionalInt(input.cooldownHours, "Espera entre compras", 1),
    gamingUnlockMinutes: gaming,
    active: true,
    createdAt: t,
    updatedAt: t,
  };
}

/* ───────────────────────── penalidade × loja ───────────────────────── */

export const SUSPENSION_HOURS = 24;

export interface ShopLock {
  /** Penalidade ativa: recompensa de jogo não é comprada nem usada ("a penalidade vence"). */
  gamingBlocked: boolean;
  /** Penalidade de nível 2 ou 3: recompensas opcionais suspensas por 24h. */
  suspendedUntil: string | null;
  reason: string | null;
}

/** `recent` = penalidades das últimas 24h (ativas ou não). */
export function shopLock(recent: readonly Penalty[], now: Date): ShopLock {
  const active = recent.find((p) => p.status === "active") ?? null;
  let suspendedUntil: number | null = null;
  for (const p of recent) {
    if (p.level < 2) continue;
    const until = Date.parse(p.startedAt) + SUSPENSION_HOURS * 3_600_000;
    if (until > now.getTime() && (suspendedUntil === null || until > suspendedUntil)) suspendedUntil = until;
  }
  const reason = suspendedUntil
    ? "Penalty Zone nível 2+: a loja fica suspensa por 24h. Os seus AP continuam guardados."
    : active
      ? "Penalidade ativa: recompensas de jogo ficam bloqueadas até você concluir a Penalty Quest."
      : null;
  return {
    gamingBlocked: active !== null,
    suspendedUntil: suspendedUntil ? new Date(suspendedUntil).toISOString() : null,
    reason,
  };
}

export function isGamingReward(reward: Reward, category: RewardCategory | undefined): boolean {
  return category?.kind === "gaming" || (reward.gamingUnlockMinutes ?? 0) > 0;
}

/* ───────────────────────── compra ───────────────────────── */

export type PurchaseBlock =
  | "inactive"
  | "insufficient_ap"
  | "rank_required"
  | "out_of_stock"
  | "cooldown"
  | "penalty_gaming"
  | "suspended";

export interface PurchaseCheck {
  ok: boolean;
  blocks: PurchaseBlock[];
  /** Mensagem do primeiro bloqueio, pronta para a tela. */
  message: string | null;
  /** Quando a espera entre compras termina. */
  cooldownEndsAt: string | null;
}

export interface PurchaseContext {
  balance: number;
  rank: Rank;
  lock: ShopLock;
  category: RewardCategory | undefined;
  /** Última compra não estornada desta recompensa. */
  lastPurchaseAt: string | null;
  now: Date;
}

export function checkPurchase(reward: Reward, ctx: PurchaseContext): PurchaseCheck {
  const blocks: PurchaseBlock[] = [];
  const msgs: string[] = [];
  let cooldownEndsAt: string | null = null;

  if (!reward.active) {
    blocks.push("inactive");
    msgs.push("Recompensa arquivada");
  }
  if (ctx.lock.suspendedUntil) {
    blocks.push("suspended");
    msgs.push(ctx.lock.reason!);
  } else if (ctx.lock.gamingBlocked && isGamingReward(reward, ctx.category)) {
    blocks.push("penalty_gaming");
    msgs.push(ctx.lock.reason!);
  }
  if (RANKS.indexOf(ctx.rank) < RANKS.indexOf(reward.minRank)) {
    blocks.push("rank_required");
    msgs.push(`Exige rank ${reward.minRank}`);
  }
  if (reward.stock !== null && reward.stock <= 0) {
    blocks.push("out_of_stock");
    msgs.push("Esgotada");
  }
  if (reward.cooldownHours && ctx.lastPurchaseAt) {
    const ends = Date.parse(ctx.lastPurchaseAt) + reward.cooldownHours * 3_600_000;
    if (ends > ctx.now.getTime()) {
      blocks.push("cooldown");
      cooldownEndsAt = new Date(ends).toISOString();
      msgs.push("Comprada há pouco tempo: espere a recarga");
    }
  }
  if (ctx.balance < reward.costAp) {
    blocks.push("insufficient_ap");
    msgs.push(`Faltam ${reward.costAp - ctx.balance} AP`);
  }
  return { ok: blocks.length === 0, blocks, message: msgs[0] ?? null, cooldownEndsAt };
}

/** Status real: uma compra não usada passa a "expired" quando vence. */
export function effectiveStatus(tx: RewardTransaction, now: Date): TransactionStatus {
  if (tx.status === "purchased" && tx.expiresAt && Date.parse(tx.expiresAt) <= now.getTime()) return "expired";
  return tx.status;
}

export const purchaseKey = (requestId: string) => `reward:purchase:${requestId}`;
export const refundKey = (txId: string) => `reward:refund:${txId}`;
