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

  it("a missão vale até o reset das 06:00 do dia seguinte, no fuso do jogador", () => {
    expect(deadlineFor("2026-11-09", TZ).toISOString()).toBe("2026-11-10T09:00:00.000Z");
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

  it("cadeia de 3 missões, vale até 06:00, dia da calibração não penaliza", async () => {
    await calibrate();
    const d = (await ctx.sys.syncTraining(player.id)).daily!;
    expect(d.items.map((i) => i.code)).toEqual(["drones", "bots_vandal", "bots_guardian", "bots_sheriff", "hard_sheriff"]);
    expect(d.sequential).toBe(true);
    expect(d.deadlineAt).toBe("2026-11-10T09:00:00.000Z");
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

  const stateOf = async () => (await ctx.sys.getDashboard(player.id)).progression;
  const penaltyRows = async () => (await ctx.db.get<{ c: number }>("SELECT COUNT(*) AS c FROM penalties"))?.c;
  const penaltyQuests = async () => (await ctx.db.get<{ c: number }>("SELECT COUNT(*) AS c FROM daily_quests WHERE kind = 'penalty'"))?.c;

  it("falhar o aquecimento desconta o AP que ele daria e 1 TP por atributo do que faltou, sem Penalty Zone", async () => {
    await calibrate();
    await finish(ctx.sys, (await ctx.sys.syncTraining(player.id)).daily!); // segunda: 28 AP + 5 da conquista
    ctx.clock.advanceDays(1);
    const tue = (await ctx.sys.syncTraining(player.id)).daily!;
    await ctx.sys.logDaily(tue.id, tue.items[0]!.id, 10); // drones (Tracking) feito, resto não
    const before = await stateOf();
    expect(before.apBalance).toBe(33);
    ctx.clock.advanceDays(1);
    await ctx.sys.syncTraining(player.id);

    const after = await stateOf();
    // Terça: aquecimento (28 AP) e Kovaaks (10 AP) falharam. Só havia 33: o saldo para em 0.
    expect(after.apBalance).toBe(0);
    // Aquecimento: Flick, Crosshair e Reação −1 (Tracking foi feito). Kovaaks de terça (Flick Tracking): Flick −1.
    expect(after.training).toMatchObject({ TRACK: 4, FLICK: 1, XHAIR: 1, REACT: 2, MIND: 2 });
    expect(after.stats).toEqual(before.stats); // atributo nunca desce
    expect(await penaltyRows()).toBe(0);
    expect(await penaltyQuests()).toBe(0);
    const dash = await ctx.sys.getDashboard(player.id);
    expect(dash.notifications.map((x) => x.title)).toEqual(expect.arrayContaining(["Aquecimento não concluído", "Kovaaks não concluído"]));
    expect(dash.history.some((h) => h.type === "train_spent" && h.attribute === "XHAIR")).toBe(true);
    expect((await ctx.sys.verifyLedger(player.id)).ok).toBe(true);

    // Rodar de novo no mesmo dia não desconta outra vez.
    await ctx.sys.syncTraining(player.id);
    expect((await stateOf()).training).toEqual(after.training);
  });

  it("Kovaaks: livre desde a virada, rodízio do dia e recompensa própria", async () => {
    await calibrate();
    const t = await ctx.sys.syncTraining(player.id); // segunda 09/11, 08:00
    const k = t.kovaaks!;
    expect(k.items[0]!.code).toBe("kovaaks_tracking"); // 09/11 cai no dia 1 do ciclo
    expect(k.unlockAt).toBeNull();
    expect(k.penalizable).toBe(false); // primeiro Kovaaks da instalação
    const r = await ctx.sys.logDaily(k.id, k.items[0]!.id, 15);
    expect(r.completedNow).toBe(true);
    expect(r.grant!.xp).toBe(40);
    expect(r.grant!.ap).toBe(10);
    expect((await stateOf()).training.TRACK).toBe(3);
    // Não conta como aquecimento nas conquistas.
    expect((await ctx.sys.getDashboard(player.id)).achievements.find((a) => a.code === "first_daily")?.unlockedAt).toBeNull();
  });

  it("dia em que o app nem abriu conta como falha e desconta", async () => {
    await calibrate();
    await finish(ctx.sys, (await ctx.sys.syncTraining(player.id)).daily!);
    ctx.clock.advanceDays(2);
    await ctx.sys.syncTraining(player.id);
    const tue = await ctx.store.read((u) => u.dailies.getByDay(player.id, "2026-11-10", "daily"));
    const tueK = await ctx.store.read((u) => u.dailies.getByDay(player.id, "2026-11-10", "kovaaks"));
    expect(tue?.status).toBe("failed");
    expect(tueK?.status).toBe("failed");
    expect((await stateOf()).apBalance).toBe(0);
  });

  it("Return Protocol: 3+ dias sumido não desconta nada", async () => {
    await calibrate();
    await finish(ctx.sys, (await ctx.sys.syncTraining(player.id)).daily!);
    const before = await stateOf();
    ctx.clock.advanceDays(5);
    await ctx.sys.syncTraining(player.id);
    const after = await stateOf();
    expect(after.apBalance).toBe(before.apBalance);
    expect(after.training).toEqual(before.training);
    const dash = await ctx.sys.getDashboard(player.id);
    expect(dash.notifications.some((x) => x.title === "Return Protocol")).toBe(true);
  });

  it("'Não consigo jogar hoje' encerra aquecimento e Kovaaks sem desconto", async () => {
    await calibrate();
    await finish(ctx.sys, (await ctx.sys.syncTraining(player.id)).daily!);
    ctx.clock.advanceDays(1);
    const t = await ctx.sys.syncTraining(player.id);
    await expect(ctx.sys.excuseDaily(t.daily!.id, "  ")).rejects.toThrow(/motivo/);
    await ctx.sys.excuseDaily(t.daily!.id, "Sem internet");
    expect((await ctx.store.read((u) => u.dailies.get(t.kovaaks!.id)))?.status).toBe("excused");
    const before = await stateOf();
    ctx.clock.advanceDays(1);
    await ctx.sys.syncTraining(player.id);
    expect((await stateOf()).apBalance).toBe(before.apBalance);
  });

  it("sequência do aquecimento e do Kovaaks no painel", async () => {
    await calibrate();
    for (let i = 0; i < 3; i++) {
      const t = await ctx.sys.syncTraining(player.id);
      await finish(ctx.sys, t.daily!);
      if (i < 2) {
        ctx.clock.advanceMinutes(11 * 60); // 19:00
        await ctx.sys.logDaily(t.kovaaks!.id, t.kovaaks!.items[0]!.id, 15);
        ctx.clock.advanceMinutes(13 * 60); // dia seguinte, 08:00
      } else {
        ctx.clock.advanceDays(1); // Kovaaks de quarta fica sem fazer
      }
    }
    await ctx.sys.syncTraining(player.id);
    const s = (await ctx.sys.getDashboard(player.id)).streaks;
    expect(s.warmup).toMatchObject({ streak: 3, best: 3, broken: false });
    expect(s.kovaaks).toMatchObject({ streak: 0, best: 2, broken: true });
    expect(s.kovaaks.days.slice(-2).map((x) => x.mark)).toEqual(["failed", "today"]);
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

describe("Kovaaks já em andamento antes do app (dias 1 a 3 feitos)", () => {
  it("instalando em 20/11 a sequência começa em 3 e vai a 4 com o Spray de hoje", async () => {
    const ctx = await setup(new FakeClock("2026-11-20T11:00:00Z")); // sexta 20/11, 08:00
    const id = ctx.player.id;
    await ctx.sys.setupTraining(id, { baseline: {}, sleepTime: "23:00" });
    const t = await ctx.sys.syncTraining(id);
    await ctx.sys.syncTraining(id); // idempotente
    expect(t.kovaaks!.items[0]!.code).toBe("kovaaks_spray");
    let s = (await ctx.sys.getDashboard(id)).streaks.kovaaks;
    expect(s).toMatchObject({ streak: 3, broken: false, totalDone: 3 });
    expect((await ctx.sys.getDashboard(id)).progression.totalXp).toBe(0); // dias antigos não dão XP

    ctx.clock.advanceMinutes(11 * 60); // 19:00
    await ctx.sys.logDaily(t.kovaaks!.id, t.kovaaks!.items[0]!.id, 15);
    s = (await ctx.sys.getDashboard(id)).streaks.kovaaks;
    expect(s).toMatchObject({ streak: 4, best: 4 });

    ctx.clock.advanceMinutes(13 * 60); // sábado 21/11, 08:00
    expect((await ctx.sys.syncTraining(id)).kovaaks!.items[0]!.code).toBe("kovaaks_tracking");
    expect((await ctx.sys.getDashboard(id)).streaks.kovaaks.streak).toBe(4);
    ctx.db.close();
  });
});

describe("reset às 06:00, sem horário limite no dia", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup(); // segunda 09/11, 08:00 (Despertar pediu 07:00, mas o dia vira às 06:00)
    await ctx.sys.setupTraining(ctx.player.id, { baseline: {} });
    await ctx.sys.syncTraining(ctx.player.id);
    ctx.clock.advanceDays(1); // terça 10/11, 08:00
  });
  afterEach(() => ctx.db.close());
  const ap = async () => (await ctx.sys.getDashboard(ctx.player.id)).progression.apBalance;

  it("o Despertar grava a virada às 06:00, seja qual for o horário informado", async () => {
    expect((await ctx.sys.getPlayer())!.dayBoundaryMinutes).toBe(360);
  });

  it("completar às 05:59 ainda vale para o dia anterior", async () => {
    const t = await ctx.sys.syncTraining(ctx.player.id);
    ctx.clock.advanceMinutes(21 * 60 + 59); // quarta 11/11, 05:59
    expect((await ctx.sys.syncTraining(ctx.player.id)).daily!.id).toBe(t.daily!.id); // ainda é terça
    const r = await finish(ctx.sys, t.daily!);
    expect(r.completedNow).toBe(true);
    await ctx.sys.logDaily(t.kovaaks!.id, t.kovaaks!.items[0]!.id, 15); // Kovaaks também vale até 05:59
    const before = await ap();
    ctx.clock.advanceMinutes(1); // 06:00
    const wed = await ctx.sys.syncTraining(ctx.player.id);
    expect(wed.daily!.gameDay).toBe("2026-11-11");
    expect((await ctx.store.read((u) => u.dailies.get(t.daily!.id)))?.status).toBe("completed");
    expect((await ctx.store.read((u) => u.dailies.get(t.kovaaks!.id)))?.status).toBe("completed");
    expect(await ap()).toBe(before); // nada descontado
    const s = (await ctx.sys.getDashboard(ctx.player.id)).streaks;
    expect(s.warmup.broken).toBe(false);
    expect(s.kovaaks.broken).toBe(false);
  });

  it("às 06:00 o dia vira e o anterior incompleto falha", async () => {
    const t = await ctx.sys.syncTraining(ctx.player.id);
    await ctx.sys.logDaily(t.daily!.id, t.daily!.items[0]!.id, 10);
    ctx.clock.advanceMinutes(21 * 60 + 59); // 05:59: ainda aberto
    expect((await ctx.store.read((u) => u.dailies.get(t.daily!.id)))?.status).toBe("active");
    ctx.clock.advanceMinutes(1); // 06:00
    await expect(ctx.sys.logDaily(t.daily!.id, t.daily!.items[1]!.id, 5)).rejects.toMatchObject({ code: "daily_expired" });
    await ctx.sys.syncTraining(ctx.player.id);
    expect((await ctx.store.read((u) => u.dailies.get(t.daily!.id)))?.status).toBe("failed");
    expect((await ctx.store.read((u) => u.dailies.get(t.kovaaks!.id)))?.status).toBe("failed");
    const s = (await ctx.sys.getDashboard(ctx.player.id)).streaks;
    expect(s.warmup).toMatchObject({ streak: 0, broken: true });
    expect(s.kovaaks).toMatchObject({ broken: true });
  });

  it("quem já tinha instalado: virada vai para 06:00 e a missão aberta perde o prazo da hora de dormir", async () => {
    const t = await ctx.sys.syncTraining(ctx.player.id);
    await ctx.db.run("UPDATE player SET day_boundary_minutes = 540");
    await ctx.db.run("UPDATE daily_quests SET deadline_at = '2026-11-11T02:00:00.000Z' WHERE id = ?", [t.daily!.id]); // 23:00, prazo antigo
    await ctx.db.run("DELETE FROM schema_migrations WHERE version = 8");
    expect(await migrate(ctx.db)).toEqual([8]);
    expect((await ctx.sys.getPlayer())!.dayBoundaryMinutes).toBe(360);
    ctx.clock.advanceMinutes(15 * 60); // terça 23:00: com o prazo antigo já teria falhado
    const again = await ctx.sys.syncTraining(ctx.player.id);
    expect(again.daily!.deadlineAt).toBe("2026-11-11T09:00:00.000Z");
    expect(again.daily!.status).toBe("active");
  });
});
