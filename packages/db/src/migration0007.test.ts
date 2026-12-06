import { describe, expect, it } from "vitest";
import { MIGRATIONS, migrate } from "./migrate.ts";
import { NodeSqliteDriver } from "./nodeDriver.ts";

/** Banco da 0.2.x com Penalty Zone ativa, atualizado para a 0.3.0. */
describe("migração 0007 (Kovaaks e fim da Penalty Zone)", () => {
  it("mantém os dados, aceita o tipo kovaaks e encerra a penalidade ativa", async () => {
    const db = new NodeSqliteDriver(":memory:");
    await migrate(db, MIGRATIONS.filter((m) => m.version <= 6));
    await db.run("INSERT INTO player (id, name, time_zone, day_boundary_minutes, created_at) VALUES ('p', 'Hunter', 'America/Sao_Paulo', 420, '2026-11-01T10:00:00Z')");
    const daily = (id: string, day: string, kind: string, status: string) =>
      db.run(
        `INSERT INTO daily_quests (id, player_id, game_day, kind, title, status, penalizable, deadline_at, items_json, created_at, updated_at, sequential)
         VALUES (?, 'p', ?, ?, 't', ?, 1, '2026-11-20T02:00:00Z', '[]', '2026-11-19T10:00:00Z', '2026-11-19T10:00:00Z', 1)`,
        [id, day, kind, status],
      );
    await daily("d1", "2026-11-18", "daily", "failed");
    await daily("pq1", "2026-11-19", "penalty", "active");
    await db.run(
      `INSERT INTO penalties (id, player_id, level, reason, source_daily_id, started_at, block_ends_at, status, penalty_quest_id, ap_lost)
       VALUES ('pen1', 'p', 1, 'teste', 'd1', '2026-11-19T10:00:00Z', '2026-11-19T12:00:00Z', 'active', 'pq1', 3)`,
    );

    expect(await migrate(db, MIGRATIONS.filter((m) => m.version <= 7))).toEqual([7]);

    expect(await db.get("SELECT status, resolved_at IS NOT NULL AS r, ap_lost FROM penalties WHERE id = 'pen1'")).toEqual({ status: "resolved", r: 1, ap_lost: 3 });
    expect(await db.get("SELECT status, excuse_reason FROM daily_quests WHERE id = 'pq1'")).toMatchObject({ status: "excused" });
    expect(await db.get("SELECT status, sequential FROM daily_quests WHERE id = 'd1'")).toEqual({ status: "failed", sequential: 1 });
    await daily("k1", "2026-11-20", "kovaaks", "active");
    await db.run("UPDATE daily_quests SET unlock_at = '2026-11-20T22:00:00Z' WHERE id = 'k1'");
    expect(await db.get("SELECT kind, unlock_at FROM daily_quests WHERE id = 'k1'")).toEqual({ kind: "kovaaks", unlock_at: "2026-11-20T22:00:00Z" });
    // A chave estrangeira de penalties continua apontando para daily_quests.
    await expect(db.run("UPDATE penalties SET source_daily_id = 'nao-existe' WHERE id = 'pen1'")).rejects.toThrow(/FOREIGN KEY/);
    expect(await db.all("PRAGMA foreign_key_check")).toEqual([]);
    db.close();
  });
});
