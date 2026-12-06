import { describe, expect, it } from "vitest";
import { MIGRATIONS, migrate } from "./migrate.ts";
import { NodeSqliteDriver } from "./nodeDriver.ts";

describe("migração 0009 (Kovaaks libera às 06:00)", () => {
  it("tira o horário das 19:00 do Kovaaks já criado", async () => {
    const db = new NodeSqliteDriver(":memory:");
    await migrate(db, MIGRATIONS.filter((m) => m.version <= 8));
    await db.run("INSERT INTO player (id, name, time_zone, day_boundary_minutes, created_at) VALUES ('p', 'Hunter', 'America/Sao_Paulo', 360, '2026-11-01T10:00:00Z')");
    await db.run(
      `INSERT INTO daily_quests (id, player_id, game_day, kind, title, status, penalizable, deadline_at, items_json, created_at, updated_at, sequential, unlock_at)
       VALUES ('k1', 'p', '2026-12-06', 'kovaaks', 't', 'active', 1, '2026-12-07T09:00:00Z', '[]', '2026-12-06T09:00:00Z', '2026-12-06T09:00:00Z', 0, '2026-12-06T22:00:00Z')`,
    );
    expect(await migrate(db)).toEqual([9]);
    expect(await db.get("SELECT unlock_at FROM daily_quests WHERE id = 'k1'")).toEqual({ unlock_at: null });
    db.close();
  });
});
