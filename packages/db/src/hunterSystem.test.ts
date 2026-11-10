import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_BASELINE, FakeClock, HunterSystem, uuidGenerator, type Player, type Store, type UnitOfWork } from "@hunter/core";
import { migrate } from "./migrate.ts";
import { NodeSqliteDriver } from "./nodeDriver.ts";
import { SqliteStore } from "./sqliteStore.ts";

const TZ = "America/Sao_Paulo";

async function setup(path = ":memory:", clock = new FakeClock("2026-11-06T13:00:00Z")) {
  const db = new NodeSqliteDriver(path);
  await migrate(db);
  const store = new SqliteStore(db);
  const sys = new HunterSystem({ store, clock, ids: uuidGenerator, deviceId: "pc-test" });
  return { db, store, sys, clock };
}

describe("HunterSystem + SQLite", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  let player: Player;

  beforeEach(async () => {
    ctx = await setup();
    player = await ctx.sys.awaken({ name: "Jin", timeZone: TZ, wakeTime: "06:00" });
  });
  afterEach(() => ctx.db.close());

  it("awakening grava a linha de base no ledger e já calcula o rank B (A − Radiant)", async () => {
    const d = await ctx.sys.getDashboard(player.id);
    expect(d.progression.stats).toEqual(DEFAULT_BASELINE);
    expect(d.player.rank).toBe("B");
    expect(d.rank).toMatchObject({ average: 74.6, calculated: "A", penaltyApplied: true, final: "B" });
    expect(d.history.filter((h) => h.source === "baseline")).toHaveLength(10);
    expect(d.level.level).toBe(1);
    expect(d.notifications[0]?.title).toBe("Despertar concluído");
    await expect(ctx.sys.awaken({ name: "Outro", timeZone: TZ, wakeTime: "06:00" })).rejects.toThrow(/Já existe/);
  });

  it("concluir quest concede XP, AP e treino (o atributo só sobe quando o treino paga o custo)", async () => {
    const q = await ctx.sys.createQuest({ playerId: player.id, title: "Estudar listas", attribute: "XHAIR", difficulty: "medium" });
    const r = await ctx.sys.completeQuest(q.id);
    expect(r.status).toBe("completed");
    const d = await ctx.sys.getDashboard(player.id);
    expect(d.progression.totalXp).toBe(40);
    expect(d.progression.apBalance).toBe(10);
    expect(d.progression.training.XHAIR).toBe(4);
    expect(d.progression.stats.XHAIR).toBe(70);
    expect(d.completedToday).toBe(1);
  });

  it("concluir duas vezes não duplica XP", async () => {
    const q = await ctx.sys.createQuest({ playerId: player.id, title: "Treino", attribute: "MOVE", difficulty: "hard" });
    await ctx.sys.completeQuest(q.id);
    const again = await ctx.sys.completeQuest(q.id);
    expect(again.status).toBe("already_completed");
    expect((await ctx.sys.getDashboard(player.id)).progression.totalXp).toBe(80);
  });

  it("dois cliques simultâneos geram um único conjunto de eventos", async () => {
    const q = await ctx.sys.createQuest({ playerId: player.id, title: "Clique duplo", attribute: "MIND" });
    const [a, b] = await Promise.all([ctx.sys.completeQuest(q.id), ctx.sys.completeQuest(q.id)]);
    expect([a.status, b.status].sort()).toEqual(["already_completed", "completed"]);
    const ledger = await ctx.sys.verifyLedger(player.id);
    expect(ledger.ok).toBe(true);
    expect(ledger.recomputed.totalXp).toBe(20);
  });

  it("o banco recusa evento com chave repetida mesmo se o código errar", async () => {
    const q = await ctx.sys.createQuest({ playerId: player.id, title: "X", attribute: "XHAIR" });
    const r = await ctx.sys.completeQuest(q.id);
    if (r.status !== "completed") throw new Error("esperava completed");
    const dup = { ...r.events[0]!, id: uuidGenerator.next() };
    await expect(ctx.store.transaction((u) => u.progression.appendEvents([dup]))).rejects.toThrow(/já registrado/);
  });

  it("ledger e promoções são imutáveis no banco", async () => {
    const q = await ctx.sys.createQuest({ playerId: player.id, title: "X", attribute: "XHAIR" });
    await ctx.sys.completeQuest(q.id);
    await expect(ctx.db.run("UPDATE progression_events SET amount = 9999")).rejects.toThrow(/immutable/);
    await expect(ctx.db.run("DELETE FROM progression_events")).rejects.toThrow(/immutable/);
  });

  it("falha no meio da conclusão desfaz tudo (rollback)", async () => {
    const q = await ctx.sys.createQuest({ playerId: player.id, title: "Frágil", attribute: "TRACK" });
    const broken: Store = {
      read: (fn) => ctx.store.read(fn),
      transaction: (fn) =>
        ctx.store.transaction((uow) => {
          const sabotaged: UnitOfWork = {
            ...uow,
            progression: { ...uow.progression, saveState: async () => { throw new Error("disco cheio"); } },
          };
          return fn(sabotaged);
        }),
    };
    const sys2 = new HunterSystem({ store: broken, clock: ctx.clock, ids: uuidGenerator, deviceId: "pc-test" });
    await expect(sys2.completeQuest(q.id)).rejects.toThrow(/disco cheio/);

    const d = await ctx.sys.getDashboard(player.id);
    expect(d.progression.totalXp).toBe(0);
    expect((await ctx.store.read((u) => u.progression.listEvents(player.id))).length).toBe(10); // só a linha de base
    expect(d.nextQuest?.id).toBe(q.id); // continua aberta
  });

  it("level up gera notificação", async () => {
    const q = await ctx.sys.createQuest({ playerId: player.id, title: "Grande", attribute: "XHAIR", difficulty: "extreme" });
    const r = await ctx.sys.completeQuest(q.id);
    if (r.status !== "completed") throw new Error();
    expect(r.levelBefore).toBe(1);
    expect(r.levelAfter.level).toBe(3); // 150 XP passa de 54 (nível 2) e de 114 (nível 3): sobe dois níveis de uma vez
    expect((await ctx.sys.getDashboard(player.id)).notifications[0]?.kind).toBe("level_up");
  });

  it("dashboard mostra a próxima missão e no máximo 5 quests", async () => {
    for (let i = 0; i < 8; i++) await ctx.sys.createQuest({ playerId: player.id, title: `Q${i}`, attribute: "TEAM" });
    const urgent = await ctx.sys.createQuest({
      playerId: player.id, title: "Urgente", attribute: "MIND", dueAt: "2026-11-06T20:00:00Z", steps: ["Abrir o arquivo", "Escrever"],
    });
    const d = await ctx.sys.getDashboard(player.id);
    expect(d.openQuests).toHaveLength(5);
    expect(d.nextQuest?.id).toBe(urgent.id);
    expect(d.nextAction?.title).toBe("Abrir o arquivo");
  });

  it("teto diário reinicia no horário de acordar, não à meia-noite", async () => {
    // 13:00Z = 10:00 local. Faz 400 XP hoje.
    for (let i = 0; i < 5; i++) {
      const q = await ctx.sys.createQuest({ playerId: player.id, title: `H${i}`, attribute: "XHAIR", difficulty: "hard" });
      await ctx.sys.completeQuest(q.id);
    }
    // 04:00Z do dia seguinte = 01:00 local, ainda antes das 06:00 → mesmo dia do jogo, rende metade
    ctx.clock.advanceMinutes(15 * 60);
    const q1 = await ctx.sys.createQuest({ playerId: player.id, title: "madrugada", attribute: "MOVE", difficulty: "hard" });
    const r1 = await ctx.sys.completeQuest(q1.id);
    expect(r1.status === "completed" && r1.xp).toBe(40);
    // 10:00Z = 07:00 local → dia novo, rende inteiro
    ctx.clock.advanceMinutes(6 * 60);
    const q2 = await ctx.sys.createQuest({ playerId: player.id, title: "manhã", attribute: "MOVE", difficulty: "hard" });
    const r2 = await ctx.sys.completeQuest(q2.id);
    expect(r2.status === "completed" && r2.xp).toBe(80);
  });

  it("treino acumulado vira +1 só no atributo treinado, um por dia, com motivo", async () => {
    // MOVE 68 custa 22 TP. Hard = 6 TP: 4 quests = 24 TP.
    for (let i = 0; i < 4; i++) {
      const q = await ctx.sys.createQuest({ playerId: player.id, title: `Strafe ${i}`, attribute: "MOVE", difficulty: "hard" });
      await ctx.sys.completeQuest(q.id);
    }
    let d = await ctx.sys.getDashboard(player.id);
    expect(d.progression.stats.MOVE).toBe(69);
    expect(d.progression.training.MOVE).toBe(2);
    const { MOVE: _m, ...others } = d.progression.stats;
    const { MOVE: _b, ...baseOthers } = DEFAULT_BASELINE;
    expect(others).toEqual(baseOthers); // nenhum outro atributo mudou
    expect(d.history[0]).toMatchObject({ type: "attr_granted", attribute: "MOVE", amount: 1, source: "training" });
    expect(d.history[0]!.reason).toMatch(/Movimentação 68 → 69/);

    // Mais 24 TP no mesmo dia: guarda, não sobe de novo.
    for (let i = 0; i < 4; i++) {
      const q = await ctx.sys.createQuest({ playerId: player.id, title: `Mais ${i}`, attribute: "MOVE", difficulty: "hard" });
      await ctx.sys.completeQuest(q.id);
    }
    d = await ctx.sys.getDashboard(player.id);
    expect(d.progression.stats.MOVE).toBe(69);
    expect(d.progression.training.MOVE).toBe(26);

    // Dia seguinte: a próxima ação converte (69 → 70 custa 23).
    ctx.clock.advanceDays(1);
    const q = await ctx.sys.createQuest({ playerId: player.id, title: "Dia 2", attribute: "MOVE", difficulty: "trivial" });
    const r = await ctx.sys.completeQuest(q.id);
    expect(r.status === "completed" && r.gains.map((g) => g.to)).toEqual([70]);
    expect((await ctx.sys.verifyLedger(player.id)).ok).toBe(true);
  });

  it("Radiant remove a penalidade e toda mudança de rank fica no histórico imutável", async () => {
    const g = await ctx.sys.setValorantStatus(player.id, { radiant: true, valorantElo: "Radiant" });
    expect(g.rankChange).toMatchObject({ fromRank: "B", toRank: "A", calculated: "A" });
    let d = await ctx.sys.getDashboard(player.id);
    expect(d.player.rank).toBe("A");
    expect(d.rank.penaltyApplied).toBe(false);
    expect(d.achievements.find((a) => a.code === "radiant")?.unlockedAt).not.toBeNull();

    await ctx.sys.setValorantStatus(player.id, { radiant: false, valorantElo: "Imortal 3" });
    d = await ctx.sys.getDashboard(player.id);
    expect(d.player.rank).toBe("B");
    expect(d.player.valorantElo).toBe("Imortal 3");
    expect(d.rankChanges.map((c) => `${c.fromRank}→${c.toRank}`)).toEqual(["E→B", "B→A", "A→B"]);
    expect(d.rankChanges[0]!.reason).toMatch(/Despertar/);
    await expect(ctx.db.run("UPDATE rank_changes SET to_rank = 'S'")).rejects.toThrow(/immutable/);
  });

  it("partida lançada dá XP e treino pelos critérios, sem inventar números", async () => {
    const r = await ctx.sys.logMatch(player.id, {
      mode: "competitive", map: "Bind", agent: "Raze", result: "win", kills: 24, deaths: 16, assists: 3, hsPct: 31, acs: null,
    });
    expect(r.grant.xp).toBe(15);
    const d = await ctx.sys.getDashboard(player.id);
    expect(d.progression.training).toMatchObject({ XHAIR: 3, FLICK: 2, REACT: 1, SENSE: 0 });
    expect(d.recentMatches[0]).toMatchObject({ map: "Bind", acs: null, hsPct: 31 });
    expect(d.matchSummary).toMatchObject({ matches: 1, kd: 1.5, avgAcs: null });
    expect(d.history.find((h) => h.attribute === "XHAIR")?.reason).toMatch(/HS% 31/);
    await expect(ctx.sys.logMatch(player.id, { mode: "competitive", map: "Bind", agent: "Raze", result: "win", kills: 1, deaths: 1, assists: 0, hsPct: 140 })).rejects.toThrow(/HS%/);
  });

  it("gera 3 semanais nos atributos mais baixos e um desafio especial, sem duplicar", async () => {
    await ctx.sys.syncTraining(player.id);
    await ctx.sys.syncTraining(player.id);
    const d = await ctx.sys.getDashboard(player.id);
    expect(d.weekly.map((q) => q.attribute)).toEqual(["MOVE", "XHAIR", "UTIL"]);
    expect(d.weekly.every((q) => q.origin === "system" && q.dueAt)).toBe(true);
    expect(d.special?.attribute).toBe("MOVE");
    expect(d.openQuests).toHaveLength(0); // as do System têm painel próprio
  });
});

describe("persistência", () => {
  it("dados sobrevivem a fechar e reabrir o banco (reinício do app)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hunter-"));
    const file = join(dir, "hunter.db");
    try {
      const a = await setup(file);
      const p = await a.sys.awaken({ name: "Jin", timeZone: TZ, wakeTime: "06:00" });
      const q = await a.sys.createQuest({ playerId: p.id, title: "Persistir", attribute: "PERC", difficulty: "medium" });
      await a.sys.completeQuest(q.id);
      await a.db.close();

      const b = await setup(file);
      expect(await migrate(b.db)).toEqual([]); // migração não roda de novo
      const d = await b.sys.getDashboard(p.id);
      expect(d.progression.totalXp).toBe(40);
      expect((await b.sys.completeQuest(q.id)).status).toBe("already_completed");
      expect((await b.sys.verifyLedger(p.id)).ok).toBe(true);
      await b.db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
