import { DomainError, type Rank, type Reward, type RewardCategory, type RewardTransaction, type ShopRepository } from "@hunter/core";
import type { SqlDriver } from "./driver.ts";

type Row = Record<string, unknown>;
const s = (v: unknown) => v as string;
const sn = (v: unknown) => (v == null ? null : (v as string));
const nn = (v: unknown) => (v == null ? null : Number(v));

function toCategory(r: Row): RewardCategory {
  return { id: s(r.id), name: s(r.name), kind: s(r.kind) as RewardCategory["kind"] };
}

function toReward(r: Row): Reward {
  return {
    id: s(r.id),
    playerId: s(r.player_id),
    categoryId: s(r.category_id),
    name: s(r.name),
    description: sn(r.description),
    costAp: Number(r.cost_ap),
    tier: s(r.tier) as Reward["tier"],
    minRank: s(r.min_rank) as Rank,
    validHours: nn(r.valid_hours),
    stock: nn(r.stock),
    cooldownHours: nn(r.cooldown_hours),
    gamingUnlockMinutes: nn(r.gaming_unlock_minutes),
    active: Number(r.active) === 1,
    createdAt: s(r.created_at),
    updatedAt: s(r.updated_at),
  };
}

function toTx(r: Row): RewardTransaction {
  return {
    id: s(r.id),
    playerId: s(r.player_id),
    rewardId: s(r.reward_id),
    rewardName: s(r.reward_name),
    costAp: Number(r.cost_ap),
    idempotencyKey: s(r.idempotency_key),
    status: s(r.status) as RewardTransaction["status"],
    purchasedAt: s(r.purchased_at),
    redeemedAt: sn(r.redeemed_at),
    expiresAt: sn(r.expires_at),
    refundedAt: sn(r.refunded_at),
  };
}

const rewardParams = (r: Reward) => [
  r.categoryId, r.name, r.description, r.costAp, r.tier, r.minRank, r.validHours, r.stock,
  r.cooldownHours, r.gamingUnlockMinutes, r.active ? 1 : 0, r.updatedAt,
];

export function buildShopRepository(db: SqlDriver): ShopRepository {
  return {
    async categories() {
      return (await db.all<Row>("SELECT * FROM reward_categories ORDER BY rowid")).map(toCategory);
    },
    async getCategory(id) {
      const r = await db.get<Row>("SELECT * FROM reward_categories WHERE id = ?", [id]);
      return r ? toCategory(r) : null;
    },
    async insertReward(r) {
      await db.run(
        `INSERT INTO rewards (category_id, name, description, cost_ap, tier, min_rank, valid_hours, stock,
           cooldown_hours, gaming_unlock_minutes, active, updated_at, id, player_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [...rewardParams(r), r.id, r.playerId, r.createdAt],
      );
    },
    async updateReward(r) {
      await db.run(
        `UPDATE rewards SET category_id = ?, name = ?, description = ?, cost_ap = ?, tier = ?, min_rank = ?, valid_hours = ?,
           stock = ?, cooldown_hours = ?, gaming_unlock_minutes = ?, active = ?, updated_at = ? WHERE id = ?`,
        [...rewardParams(r), r.id],
      );
    },
    async getReward(id) {
      const r = await db.get<Row>("SELECT * FROM rewards WHERE id = ?", [id]);
      return r ? toReward(r) : null;
    },
    async listRewards(playerId, includeArchived) {
      const rows = await db.all<Row>(
        `SELECT * FROM rewards WHERE player_id = ? ${includeArchived ? "" : "AND active = 1"} ORDER BY cost_ap, created_at`,
        [playerId],
      );
      return rows.map(toReward);
    },
    async insertTransaction(t) {
      try {
        await db.run(
          `INSERT INTO reward_transactions (id, player_id, reward_id, reward_name, cost_ap, idempotency_key, status,
             purchased_at, redeemed_at, expires_at, refunded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [t.id, t.playerId, t.rewardId, t.rewardName, t.costAp, t.idempotencyKey, t.status, t.purchasedAt, t.redeemedAt, t.expiresAt, t.refundedAt],
        );
      } catch (err) {
        if (String(err).includes("UNIQUE constraint failed: reward_transactions.idempotency_key")) {
          throw new DomainError("duplicate_event", `Compra já registrada: ${t.idempotencyKey}`);
        }
        throw err;
      }
    },
    async updateTransaction(t) {
      await db.run(
        "UPDATE reward_transactions SET status = ?, redeemed_at = ?, expires_at = ?, refunded_at = ? WHERE id = ?",
        [t.status, t.redeemedAt, t.expiresAt, t.refundedAt, t.id],
      );
    },
    async getTransaction(id) {
      const r = await db.get<Row>("SELECT * FROM reward_transactions WHERE id = ?", [id]);
      return r ? toTx(r) : null;
    },
    async getTransactionByKey(key) {
      const r = await db.get<Row>("SELECT * FROM reward_transactions WHERE idempotency_key = ?", [key]);
      return r ? toTx(r) : null;
    },
    async listTransactions(playerId, limit) {
      const rows = await db.all<Row>(
        "SELECT * FROM reward_transactions WHERE player_id = ? ORDER BY purchased_at DESC, id DESC LIMIT ?",
        [playerId, limit],
      );
      return rows.map(toTx);
    },
    async lastPurchaseAt(rewardId) {
      const r = await db.get<{ at: string | null }>(
        "SELECT MAX(purchased_at) AS at FROM reward_transactions WHERE reward_id = ? AND status <> 'refunded'",
        [rewardId],
      );
      return r?.at ?? null;
    },
  };
}
