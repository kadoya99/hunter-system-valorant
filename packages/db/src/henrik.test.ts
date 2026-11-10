import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_BASELINE, FakeClock, HunterSystem, uuidGenerator, type Player } from "@hunter/core";
import { henrikMatch } from "../../core/src/matches/henrik.test.ts";
import { migrate } from "./migrate.ts";
import { NodeSqliteDriver } from "./nodeDriver.ts";
import { SqliteStore } from "./sqliteStore.ts";

const TZ = "America/Sao_Paulo";

async function setup(baseline = DEFAULT_BASELINE, radiant = false) {
  const db = new NodeSqliteDriver(":memory:");
  await migrate(db);
  const clock = new FakeClock("2026-11-09T15:00:00Z");
  const sys = new HunterSystem({ store: new SqliteStore(db), clock, ids: uuidGenerator, deviceId: "pc" });
  const player = await sys.awaken({ name: "Irmao", timeZone: TZ, wakeTime: "09:00", baseline, radiant });
  return { db, sys, clock, player };
}

describe("importação HenrikDev", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  let player: Player;
  beforeEach(async () => {
    ctx = await setup();
    player = ctx.player;
  });
  afterEach(() => ctx.db.close());

  it("sem Riot ID salvo não importa", async () => {
    await expect(ctx.sys.importHenrikMatches(player.id, { data: [] })).rejects.toThrow(/Riot ID/);
  });

  it("valida o que é salvo e não devolve a chave para a tela", async () => {
    await expect(ctx.sys.saveIntegration(player.id, { riotId: "semtag", region: "br", apiKey: "", rankGate: true })).rejects.toThrow(/Nick#TAG/);
    await ctx.sys.saveIntegration(player.id, { riotId: "Irmao#BR1", region: "br", apiKey: "HDEV-abc", rankGate: true });
    // Chave vazia mantém a anterior.
    await ctx.sys.saveIntegration(player.id, { riotId: "Irmao#BR1", region: "br", apiKey: "", rankGate: true });
    expect((await ctx.sys.getIntegration(player.id)).apiKey).toBe("HDEV-abc");
    const d = await ctx.sys.getDashboard(player.id);
    expect(d.integration).toEqual({ riotId: "Irmao#BR1", region: "br", hasKey: true, rankGate: true, lastImportAt: null });
    expect(JSON.stringify(d)).not.toContain("HDEV-abc");
  });

  it("importa, avalia e nunca duplica a mesma partida", async () => {
    await ctx.sys.saveIntegration(player.id, { riotId: "Irmao#BR1", region: "br", apiKey: "k", rankGate: true });
    const json = { data: [henrikMatch({ id: "m1", hs: 31, body: 59 }), henrikMatch({ id: "m2", queue: "spikerush" })] };
    const r1 = await ctx.sys.importHenrikMatches(player.id, json);
    expect(r1.imported.map((m) => [m.externalId, m.source])).toEqual([["m1", "henrik"]]);
    expect(r1.skipped).toHaveLength(1);
    expect(r1.grant.xp).toBe(15);
    const d = await ctx.sys.getDashboard(player.id);
    expect(d.progression.training).toMatchObject({ XHAIR: 3, FLICK: 2, REACT: 1, SENSE: 2, TRACK: 1, MOVE: 0 });
    expect(d.history.some((h) => h.reason?.includes("Jett em Ascent"))).toBe(true);

    const r2 = await ctx.sys.importHenrikMatches(player.id, json);
    expect(r2).toMatchObject({ imported: [], duplicates: 1 });
    expect((await ctx.sys.getDashboard(player.id)).recentMatches).toHaveLength(1);
    await expect(ctx.db.run("INSERT INTO matches (id, player_id, played_at, mode, map, agent, result, kills, deaths, assists, notes, created_at, external_id, source) SELECT 'z', player_id, played_at, mode, map, agent, result, kills, deaths, assists, notes, created_at, external_id, source FROM matches LIMIT 1")).rejects.toThrow(/UNIQUE/);
  });
});

describe("trava de rank pelas partidas", () => {
  // Média 71,9 com Radiant: rank B. Um +1 em Movimentação leva a média a 72 → A.
  const nearA = { ...DEFAULT_BASELINE, FLICK: 72, TRACK: 72, MOVE: 71, REACT: 72, XHAIR: 72, PERC: 72, SENSE: 72, UTIL: 72, TEAM: 72, MIND: 72 };

  async function trainMove(ctx: Awaited<ReturnType<typeof setup>>) {
    for (let i = 0; i < 5; i++) {
      const q = await ctx.sys.createQuest({ playerId: ctx.player.id, title: `Strafe ${i}`, attribute: "MOVE", difficulty: "hard" });
      await ctx.sys.completeQuest(q.id);
    }
  }

  it("atributo sobe, mas o rank fica segurado sem partidas; desligar a trava libera", async () => {
    const ctx = await setup(nearA, true);
    expect(ctx.player.rank).toBe("B");
    await trainMove(ctx);
    let d = await ctx.sys.getDashboard(ctx.player.id);
    expect(d.progression.stats.MOVE).toBe(72);
    expect(d.rank.final).toBe("A");
    expect(d.player.rank).toBe("B");
    expect(d.rankHold).toMatchObject({ target: "A", gate: { allowed: false } });
    expect(d.notifications.some((n) => n.title === "Rank A segurado")).toBe(true);

    await ctx.sys.saveIntegration(ctx.player.id, { riotId: "", region: "br", apiKey: "", rankGate: false });
    d = await ctx.sys.getDashboard(ctx.player.id);
    expect(d.player.rank).toBe("A");
    expect(d.rankHold).toBeNull();
    ctx.db.close();
  });

  it("com 10+ partidas sem piora o rank sobe na próxima ação", async () => {
    const ctx = await setup(nearA, true);
    await trainMove(ctx);
    expect((await ctx.sys.getDashboard(ctx.player.id)).player.rank).toBe("B");
    for (let i = 0; i < 10; i++) {
      await ctx.sys.logMatch(ctx.player.id, { mode: "competitive", map: "Bind", agent: "Raze", result: "win", kills: 18, deaths: 15, assists: 3, playedAt: `2026-11-0${(i % 9) + 1}T1${i}:00:00Z` });
    }
    const d = await ctx.sys.getDashboard(ctx.player.id);
    expect(d.progress.verdict).toBe("stable");
    expect(d.player.rank).toBe("A");
    expect(d.rankChanges.at(-1)).toMatchObject({ fromRank: "B", toRank: "A" });
    ctx.db.close();
  });
});

describe("migração 0006", () => {
  it("apaga só partidas importadas fora do competitivo", async () => {
    const db = new NodeSqliteDriver(":memory:");
    const all = (await import("./migrate.ts")).MIGRATIONS;
    await migrate(db, all.filter((m) => m.version <= 5));
    await db.run("INSERT INTO player (id, name, created_at) VALUES ('p', 'x', '')").catch(() => undefined);
    const ins = (id: string, mode: string, source: string) =>
      db.run(`INSERT INTO matches (id, player_id, played_at, mode, map, agent, result, kills, deaths, assists, created_at, external_id, source)
              VALUES (?, 'p', '', ?, 'Bind', 'Raze', 'win', 1, 1, 1, '', ?, ?)`, [id, mode, source === "henrik" ? id : null, source]);
    await db.exec("PRAGMA foreign_keys = OFF");
    await ins("a", "deathmatch", "henrik");
    await ins("b", "competitive", "henrik");
    await ins("c", "deathmatch", "manual");
    await migrate(db);
    const ids = (await db.all<{ id: string }>("SELECT id FROM matches ORDER BY id")).map((r) => r.id);
    expect(ids).toEqual(["b", "c"]);
    db.close();
  });
});
