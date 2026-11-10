import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  activeSpec,
  adjustLevels,
  deadlineFor,
  evaluateWeek,
  FakeClock,
  HunterSystem,
  initialLevels,
  uuidGenerator,
  type DailyQuest,
  type Player,
} from "@hunter/core";
import { migrate } from "./migrate.ts";
import { NodeSqliteDriver } from "./nodeDriver.ts";
import { SqliteStore } from "./sqliteStore.ts";

const TZ = "America/Sao_Paulo"; // UTC-3, sem horário de verão
// Segunda-feira 09/11/2026, 08:00 local
const MONDAY_8AM = "2026-11-09T11:00:00Z";

describe("regras puras", () => {
  it("metas da cadeia são fixas: não sobem nem descem com a semana", () => {
    const lv = initialLevels({});
    expect(lv).toMatchObject({ drones: 10, bots_vandal: 5, bots_guardian: 3, bots_sheriff: 2, hard_sheriff: 60 });
    expect(adjustLevels(lv, "up")).toEqual(lv);
    expect(adjustLevels(lv, "down")).toEqual(lv);
  });

  it("veredito da semana", () => {
    const mk = (status: DailyQuest["status"]) => ({ kind: "daily", status }) as DailyQuest;
    expect(evaluateWeek([...Array(5)].map(() => mk("completed"))).verdict).toBe("up");
    expect(evaluateWeek([mk("completed"), mk("completed"), mk("excused"), mk("failed")]).verdict).toBe("hold");
    expect(evaluateWeek([mk("completed"), mk("failed"), mk("failed")]).verdict).toBe("down");
  });

  it("prazo é a hora de dormir no fuso do jogador", () => {
    expect(deadlineFor("2026-11-09", 23 * 60, 7 * 60, TZ).toISOString()).toBe("2026-11-10T02:00:00.000Z");
    expect(deadlineFor("2026-11-09", 60, 7 * 60, TZ).toISOString()).toBe("2026-11-10T04:00:00.000Z");
  });
});

async function setup(clock = new FakeClock(MONDAY_8AM)) {
  const db = new NodeSqliteDriver(":memory:");
  await migrate(db);
  const store = new SqliteStore(db);
  const sys = new HunterSystem({ store, clock, ids: uuidGenerator, deviceId: "pc" });
  const player = await sys.awaken({ name: "Hunter", timeZone: TZ, wakeTime: "07:00" });
  return { db, store, sys, clock, player };
}

async function finish(sys: HunterSystem, d: DailyQuest) {
  let r;
  for (const i of d.items) r = await sys.logDaily(d.id, i.id, activeSpec(i).target);
  return r!;
}

describe("Daily Quest de Valorant", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  let player: Player;
  beforeEach(async () => {
    ctx = await setup();
    player = ctx.player;
  });
  afterEach(() => ctx.db.close());

  const calibrate = () => ctx.sys.setupTraining(player.id, { baseline: {}, sleepTime: "23:00" });

  it("sem calibração não existe Daily", async () => {
    expect((await ctx.sys.syncTraining(player.id)).configured).toBe(false);
  });

  it("cadeia de 3 missões, prazo 23:00, dia da calibração não penaliza", async () => {
    await calibrate();
    const d = (await ctx.sys.syncTraining(player.id)).daily!;
    expect(d.items.map((i) => i.code)).toEqual(["drones", "bots_vandal", "bots_guardian", "bots_sheriff", "hard_sheriff"]);
    expect(d.sequential).toBe(true);
    expect(d.deadlineAt).toBe("2026-11-10T02:00:00.000Z");
    expect(d.penalizable).toBe(false);
    expect((await ctx.sys.syncTraining(player.id)).daily!.id).toBe(d.id);
  });

  it("a ordem é cobrada também pelo banco (recarregando a Daily)", async () => {
    await calibrate();
    const d = (await ctx.sys.syncTraining(player.id)).daily!;
    await expect(ctx.sys.logDaily(d.id, d.items[4]!.id, 60)).rejects.toMatchObject({ code: "item_locked" });
  });

  it("concluir tudo entrega recompensa uma única vez, em treino", async () => {
    await calibrate();
    const d = (await ctx.sys.syncTraining(player.id)).daily!;
    const r = await finish(ctx.sys, d);
    expect(r.completedNow).toBe(true);
    expect(r.grant!.xp).toBe(130); // 60 + 10 × 5 itens, + 20 da conquista "Primeiro aquecimento"
    expect(r.grant!.ap).toBe(33); // 28 + 5 da conquista
    expect(r.grant!.achievements.map((a) => a.code)).toContain("first_daily");
    const dash = await ctx.sys.getDashboard(player.id);
    expect(dash.progression.training).toMatchObject({ TRACK: 4, FLICK: 3, XHAIR: 2, REACT: 3, MIND: 2 });
    await expect(ctx.sys.logDaily(d.id, d.items[0]!.id, 1)).rejects.toThrow(/encerrada/);
    expect((await ctx.sys.verifyLedger(player.id)).ok).toBe(true);
  });

  it("progresso parcial não dá recompensa e pode ser desfeito", async () => {
    await calibrate();
    const d = (await ctx.sys.syncTraining(player.id)).daily!;
    const item = d.items[0]!;
    await ctx.sys.logDaily(d.id, item.id, 6);
    const r = await ctx.sys.logDaily(d.id, item.id, -1);
    expect(r.daily.items[0]!.progress).toBe(5);
    expect(r.grant).toBeNull();
  });

  it("falhar uma Daily penalizável abre a Penalty Zone com Penalty Quest e perda de AP", async () => {
    await calibrate();
    await finish(ctx.sys, (await ctx.sys.syncTraining(player.id)).daily!); // segunda: 28 AP + 5 da conquista
    ctx.clock.advanceDays(1);
    const tue = (await ctx.sys.syncTraining(player.id)).daily!;
    await ctx.sys.logDaily(tue.id, tue.items[0]!.id, 10); // drones feito, resto não
    ctx.clock.advanceDays(1);
    const t = await ctx.sys.syncTraining(player.id);

    expect(t.penalty?.level).toBe(1);
    expect(t.penalty?.apLost).toBe(1); // 5% de 33
    const pq = t.penaltyQuest!;
    expect(pq.sequential).toBe(false);
    expect(pq.items.find((i) => i.code === "drones")).toBeUndefined();
    expect(pq.items.find((i) => i.code === "hard_sheriff")!.target).toBe(30);
    expect(pq.items.at(-1)).toMatchObject({ code: "dm_headshot", target: 1 });
    const dash = await ctx.sys.getDashboard(player.id);
    expect(dash.progression.apBalance).toBe(32);

    const r = await finish(ctx.sys, pq);
    expect(r.penaltyResolved).toBe(true);
    expect((await ctx.sys.syncTraining(player.id)).penalty).toBeNull();
  });

  it("nunca existe mais de uma penalidade ativa", async () => {
    await calibrate();
    await ctx.sys.syncTraining(player.id);
    ctx.clock.advanceDays(1);
    await ctx.sys.syncTraining(player.id);
    ctx.clock.advanceDays(2);
    const t = await ctx.sys.syncTraining(player.id);
    expect(t.penalty).not.toBeNull();
    const n = await ctx.db.get<{ c: number }>("SELECT COUNT(*) AS c FROM penalties WHERE status = 'active'");
    expect(n?.c).toBe(1);
  });

  it("dia em que o app nem abriu conta como falha", async () => {
    await calibrate();
    await ctx.sys.syncTraining(player.id);
    ctx.clock.advanceDays(2);
    const t = await ctx.sys.syncTraining(player.id);
    expect(t.penalty).not.toBeNull();
    const tue = await ctx.store.read((u) => u.dailies.getByDay(player.id, "2026-11-10", "daily"));
    expect(tue?.status).toBe("failed");
  });

  it("Return Protocol: 3+ dias sumido não gera penalidade", async () => {
    await calibrate();
    await ctx.sys.syncTraining(player.id);
    ctx.clock.advanceDays(5);
    const t = await ctx.sys.syncTraining(player.id);
    expect(t.penalty).toBeNull();
    const dash = await ctx.sys.getDashboard(player.id);
    expect(dash.notifications.some((x) => x.title === "Return Protocol")).toBe(true);
  });

  it("'Estou doente' encerra sem penalidade e sem recompensa", async () => {
    await calibrate();
    await ctx.sys.syncTraining(player.id);
    ctx.clock.advanceDays(1);
    const tue = (await ctx.sys.syncTraining(player.id)).daily!;
    await expect(ctx.sys.excuseDaily(tue.id, "  ")).rejects.toThrow(/motivo/);
    await ctx.sys.excuseDaily(tue.id, "Sem internet");
    ctx.clock.advanceDays(1);
    expect((await ctx.sys.syncTraining(player.id)).penalty).toBeNull();
  });

  it("Penalty Quest falhada gera nova penalidade de nível maior", async () => {
    await calibrate();
    await ctx.sys.syncTraining(player.id);
    ctx.clock.advanceDays(1);
    await ctx.sys.syncTraining(player.id);
    ctx.clock.advanceDays(1);
    const first = (await ctx.sys.syncTraining(player.id)).penalty!;
    expect(first.level).toBe(1);
    ctx.clock.advanceDays(1);
    const second = (await ctx.sys.syncTraining(player.id)).penalty!;
    expect(second.id).not.toBe(first.id);
    expect(second.level).toBe(2);
    expect((await ctx.store.read((u) => u.penalties.get(first.id)))?.status).toBe("expired");
  });

  it("uma semana de Daily faz o treino virar ponto de atributo, aos poucos", async () => {
    await calibrate();
    for (let i = 0; i < 7; i++) {
      await finish(ctx.sys, (await ctx.sys.syncTraining(player.id)).daily!);
      ctx.clock.advanceDays(1);
    }
    const d = await ctx.sys.getDashboard(player.id);
    // TRACK 78 custa 36 TP: 7 × 4 = 28, ainda não subiu.
    expect(d.progression.stats.TRACK).toBe(78);
    // REACT 76 custa 33 TP: 7 × 3 = 21, não subiu. FLICK 74 custa 30: 21, não subiu.
    expect(d.progression.stats.REACT).toBe(76);
    // MIND 76 custa 33: 7 × 2 = 14. Nada sobe numa semana: evolução gradual.
    expect(d.progression.stats.MIND).toBe(76);
    expect(d.achievements.find((a) => a.code === "daily_7")?.unlockedAt).not.toBeNull();
  });
});
