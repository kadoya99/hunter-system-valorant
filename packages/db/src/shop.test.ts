import { describe, expect, it } from "vitest";
import {
  apEconomy,
  FakeClock,
  HunterSystem,
  looksEssential,
  suggestedPrice,
  uuidGenerator,
  type NewRewardInput,
  type Penalty,
  type ProgressionEvent,
} from "@hunter/core";
import { migrate } from "./migrate.ts";
import { NodeSqliteDriver } from "./nodeDriver.ts";
import { SqliteStore } from "./sqliteStore.ts";

const TZ = "America/Sao_Paulo";
const MONDAY_8AM = "2026-11-09T11:00:00Z";

async function setup() {
  const db = new NodeSqliteDriver(":memory:");
  await migrate(db);
  const store = new SqliteStore(db);
  const clock = new FakeClock(MONDAY_8AM);
  const sys = new HunterSystem({ store, clock, ids: uuidGenerator, deviceId: "pc" });
  const player = await sys.awaken({ name: "Hunter", timeZone: TZ, wakeTime: "07:00" });

  /** Dá AP direto no ledger, como se viesse de quests. */
  async function giveAp(amount: number) {
    await store.transaction(async (uow) => {
      const e: ProgressionEvent = {
        id: uuidGenerator.next(), playerId: player.id, type: "ap_granted", amount, attribute: null,
        sourceType: "quest", sourceId: "teste", idempotencyKey: `teste:${uuidGenerator.next()}`,
        occurredAt: clock.now().toISOString(), gameDay: "2026-11-09", hlc: "0", deviceId: "pc", ruleVersion: 1, reason: "teste",
      };
      await uow.progression.appendEvents([e]);
      const s = await uow.progression.getState(player.id);
      await uow.progression.saveState(player.id, { ...s, apBalance: s.apBalance + amount });
    });
  }

  /** Penalidade gravada direto (o fluxo real já é testado em training.test.ts). */
  async function addPenalty(level: 1 | 2 | 3, status: Penalty["status"] = "active") {
    await sys.setupTraining(player.id, { baseline: {}, sleepTime: "23:00" });
    const daily = (await sys.syncTraining(player.id)).daily!;
    await store.transaction((uow) =>
      uow.penalties.insert({
        id: uuidGenerator.next(), playerId: player.id, level, reason: "teste", sourceDailyId: daily.id,
        startedAt: clock.now().toISOString(), blockEndsAt: clock.now().toISOString(), status,
        resolvedAt: null, penaltyQuestId: null, apLost: 0,
      }),
    );
  }

  const reward = (over: Partial<NewRewardInput> = {}) =>
    sys.createReward(player.id, { categoryId: "cat-leisure", name: "Episódio de série", costAp: 75, tier: "small", ...over });

  return { db, store, sys, clock, player, giveAp, addPenalty, reward };
}

describe("regras puras da loja", () => {
  it("preço sugerido por tier: 3, 21 e 120 dias de AP", () => {
    expect(suggestedPrice("small", 25)).toBe(75);
    expect(suggestedPrice("mid", 25)).toBe(525);
    expect(suggestedPrice("premium", 25)).toBe(3000);
  });

  it("sem 4 semanas de dados, a média é estimada", () => {
    const e = apEconomy([], new Date(MONDAY_8AM), null);
    expect(e.estimated).toBe(true);
    expect(e.apPerDay).toBe(25);
  });

  it("média real = mediana de 4 semanas e ignora estorno", () => {
    const now = new Date("2026-12-31T12:00:00Z");
    const ev = (daysAgo: number, amount: number, sourceType: ProgressionEvent["sourceType"] = "quest") =>
      ({ type: "ap_granted", amount, sourceType, occurredAt: new Date(now.getTime() - daysAgo * 86_400_000).toISOString() }) as ProgressionEvent;
    const events = [ev(1, 100), ev(8, 140), ev(15, 160), ev(22, 0), ev(2, 999, "reward")];
    const e = apEconomy(events, now, "2026-11-01T00:00:00Z");
    expect(e.estimated).toBe(false);
    expect(e.apPerWeek).toBe(120); // ordenado 0,100,140,160 → (100+140)/2
  });

  it("reconhece necessidade básica sem acento e por palavra inteira", () => {
    expect(looksEssential("Almoço")).toBe("almoco");
    expect(looksEssential("Tomar remédio")).toBe("remedio");
    expect(looksEssential("Pizza no sábado")).toBeNull();
    expect(looksEssential("Sonoplastia nova")).toBeNull();
  });
});

describe("Reward Shop", () => {
  it("compra debita AP pelo ledger e o cache bate com o ledger", async () => {
    const c = await setup();
    await c.giveAp(100);
    const r = await c.reward();
    const res = await c.sys.purchaseReward(c.player.id, r.id, "req-1");
    expect(res.status).toBe("purchased");
    expect(res.balance).toBe(25);
    const shop = await c.sys.getShop(c.player.id);
    expect(shop.balance).toBe(25);
    expect(shop.transactions[0]!.rewardName).toBe("Episódio de série");
    expect((await c.sys.verifyLedger(c.player.id)).ok).toBe(true);
  });

  it("clique duplo (mesmo requestId) não compra duas vezes", async () => {
    const c = await setup();
    await c.giveAp(200);
    const r = await c.reward();
    const [a, b] = await Promise.all([
      c.sys.purchaseReward(c.player.id, r.id, "req-x"),
      c.sys.purchaseReward(c.player.id, r.id, "req-x"),
    ]);
    expect([a.status, b.status].sort()).toEqual(["already_purchased", "purchased"]);
    expect((await c.sys.getShop(c.player.id)).balance).toBe(125);
    expect((await c.sys.getShop(c.player.id)).transactions).toHaveLength(1);
  });

  it("sem saldo não compra e o AP nunca fica negativo", async () => {
    const c = await setup();
    await c.giveAp(50);
    const r = await c.reward();
    await expect(c.sys.purchaseReward(c.player.id, r.id, "req-1")).rejects.toMatchObject({ code: "insufficient_ap" });
    const shop = await c.sys.getShop(c.player.id);
    expect(shop.balance).toBe(50);
    expect(shop.transactions).toHaveLength(0);
    expect(shop.items[0]!.check.message).toBe("Faltam 25 AP");
  });

  it("item essencial é recusado na criação", async () => {
    const c = await setup();
    await expect(c.reward({ name: "Jantar" })).rejects.toMatchObject({ code: "essential_reward" });
    await expect(c.reward({ categoryId: "cat-essential", name: "Qualquer coisa" })).rejects.toMatchObject({ code: "essential_reward" });
    expect((await c.sys.getShop(c.player.id)).categories.some((k) => k.kind === "essential")).toBe(false);
  });

  it("penalidade ativa bloqueia recompensa de jogo, mas não as outras", async () => {
    const c = await setup();
    await c.giveAp(500);
    const game = await c.reward({ categoryId: "cat-gaming", name: "1h de jogo", costAp: 100, gamingUnlockMinutes: 60 });
    const serie = await c.reward();
    await c.addPenalty(1);
    await expect(c.sys.purchaseReward(c.player.id, game.id, "r1")).rejects.toMatchObject({ code: "penalty_gaming" });
    expect((await c.sys.purchaseReward(c.player.id, serie.id, "r2")).status).toBe("purchased");
  });

  it("jogo comprado antes da penalidade não é usado enquanto ela estiver ativa", async () => {
    const c = await setup();
    await c.giveAp(500);
    const game = await c.reward({ categoryId: "cat-gaming", name: "1h de jogo", costAp: 100 });
    const { transaction } = await c.sys.purchaseReward(c.player.id, game.id, "r1");
    await c.addPenalty(1);
    await expect(c.sys.redeemPurchase(transaction.id)).rejects.toMatchObject({ code: "penalty_gaming" });
  });

  it("penalidade nível 2 suspende a loja por 24h, mesmo depois de resolvida", async () => {
    const c = await setup();
    await c.giveAp(500);
    const serie = await c.reward();
    await c.addPenalty(2, "resolved");
    await expect(c.sys.purchaseReward(c.player.id, serie.id, "r1")).rejects.toMatchObject({ code: "suspended" });
    c.clock.advanceMinutes(24 * 60 + 1);
    expect((await c.sys.purchaseReward(c.player.id, serie.id, "r2")).status).toBe("purchased");
  });

  it("estoque baixa na compra e volta no estorno; estorno devolve o AP", async () => {
    const c = await setup();
    await c.giveAp(200);
    const r = await c.reward({ stock: 1 });
    const { transaction } = await c.sys.purchaseReward(c.player.id, r.id, "r1");
    await expect(c.sys.purchaseReward(c.player.id, r.id, "r2")).rejects.toMatchObject({ code: "out_of_stock" });
    await c.sys.refundPurchase(transaction.id);
    const shop = await c.sys.getShop(c.player.id);
    expect(shop.balance).toBe(200);
    expect(shop.items[0]!.reward.stock).toBe(1);
    expect(shop.transactions[0]!.status).toBe("refunded");
    expect((await c.sys.verifyLedger(c.player.id)).ok).toBe(true);
    // estornar de novo não devolve duas vezes
    await c.sys.refundPurchase(transaction.id);
    expect((await c.sys.getShop(c.player.id)).balance).toBe(200);
  });

  it("recarga entre compras", async () => {
    const c = await setup();
    await c.giveAp(500);
    const r = await c.reward({ cooldownHours: 24 });
    await c.sys.purchaseReward(c.player.id, r.id, "r1");
    await expect(c.sys.purchaseReward(c.player.id, r.id, "r2")).rejects.toMatchObject({ code: "cooldown" });
    c.clock.advanceMinutes(24 * 60);
    expect((await c.sys.purchaseReward(c.player.id, r.id, "r3")).status).toBe("purchased");
  });

  it("compra com validade vence e não pode mais ser usada", async () => {
    const c = await setup();
    await c.giveAp(100);
    const r = await c.reward({ validHours: 48 });
    const { transaction } = await c.sys.purchaseReward(c.player.id, r.id, "r1");
    c.clock.advanceMinutes(49 * 60);
    expect((await c.sys.getShop(c.player.id)).transactions[0]!.status).toBe("expired");
    await expect(c.sys.redeemPurchase(transaction.id)).rejects.toMatchObject({ code: "not_redeemable" });
  });

  it("recompensa com rank mínimo acima do atual fica bloqueada", async () => {
    const c = await setup();
    await c.giveAp(5000);
    const r = await c.reward({ minRank: "A", tier: "premium", costAp: 3000 }); // jogador começa em B
    await expect(c.sys.purchaseReward(c.player.id, r.id, "r1")).rejects.toMatchObject({ code: "rank_required" });
  });

  it("histórico de compra não pode ser apagado nem ter o preço alterado", async () => {
    const c = await setup();
    await c.giveAp(100);
    const r = await c.reward();
    const { transaction } = await c.sys.purchaseReward(c.player.id, r.id, "r1");
    await expect(c.db.run("DELETE FROM reward_transactions WHERE id = ?", [transaction.id])).rejects.toThrow(/imutável/);
    await expect(c.db.run("UPDATE reward_transactions SET cost_ap = 1 WHERE id = ?", [transaction.id])).rejects.toThrow(/não mudam/);
  });

  it("arquivar tira da loja e mantém o histórico", async () => {
    const c = await setup();
    await c.giveAp(100);
    const r = await c.reward();
    await c.sys.purchaseReward(c.player.id, r.id, "r1");
    await c.sys.archiveReward(r.id);
    const shop = await c.sys.getShop(c.player.id);
    expect(shop.items).toHaveLength(0);
    expect(shop.transactions).toHaveLength(1);
  });
});
