import type { SqlDriver } from "./driver.ts";
import { m0001_init } from "./migrations/0001_init.ts";
import { m0002_daily_quest } from "./migrations/0002_daily_quest.ts";
import { m0003_reward_shop } from "./migrations/0003_reward_shop.ts";
import { m0004_valorant } from "./migrations/0004_valorant.ts";
import { m0005_henrik } from "./migrations/0005_henrik.ts";
import { m0006_only_competitive } from "./migrations/0006_only_competitive.ts";
import { m0007_kovaaks } from "./migrations/0007_kovaaks.ts";
import { m0008_reset_6h } from "./migrations/0008_reset_6h.ts";
import { m0009_kovaaks_6h } from "./migrations/0009_kovaaks_6h.ts";

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

/** Lista ordenada. Nunca reordenar nem editar uma migração já publicada. */
export const MIGRATIONS: Migration[] = [
  { version: 1, name: "init", sql: m0001_init },
  { version: 2, name: "daily_quest", sql: m0002_daily_quest },
  { version: 3, name: "reward_shop", sql: m0003_reward_shop },
  { version: 4, name: "valorant", sql: m0004_valorant },
  { version: 5, name: "henrik", sql: m0005_henrik },
  { version: 6, name: "only_competitive", sql: m0006_only_competitive },
  { version: 7, name: "kovaaks", sql: m0007_kovaaks },
  { version: 8, name: "reset_6h", sql: m0008_reset_6h },
  { version: 9, name: "kovaaks_6h", sql: m0009_kovaaks_6h },
];

export async function migrate(db: SqlDriver, migrations: Migration[] = MIGRATIONS): Promise<number[]> {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`);
  const done = new Set((await db.all<{ version: number }>("SELECT version FROM schema_migrations")).map((r) => r.version));
  const applied: number[] = [];
  for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
    if (done.has(m.version)) continue;
    await db.transaction(async () => {
      await db.exec(m.sql);
      await db.run("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)", [m.version, m.name, new Date().toISOString()]);
    });
    applied.push(m.version);
  }
  return applied;
}
