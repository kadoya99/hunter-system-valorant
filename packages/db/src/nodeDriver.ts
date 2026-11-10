import { DatabaseSync } from "node:sqlite";
import type { SqlDriver, SqlParams } from "./driver.ts";
import { TxQueue } from "./txQueue.ts";

/**
 * Driver para Node (testes e ferramentas de linha de comando).
 * Usa o SQLite embutido no Node 22.5+, sem dependência nativa.
 */
export class NodeSqliteDriver implements SqlDriver {
  private readonly db: DatabaseSync;
  private readonly tx: TxQueue;

  constructor(path: string = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA foreign_keys = ON;");
    if (path !== ":memory:") this.db.exec("PRAGMA journal_mode = WAL;");
    this.tx = new TxQueue(
      async () => this.db.exec("BEGIN IMMEDIATE"),
      async () => this.db.exec("COMMIT"),
      async () => this.db.exec("ROLLBACK"),
    );
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async run(sql: string, params: SqlParams = []): Promise<{ changes: number }> {
    const r = this.db.prepare(sql).run(...params);
    return { changes: Number(r.changes) };
  }

  async get<T>(sql: string, params: SqlParams = []): Promise<T | undefined> {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  async all<T>(sql: string, params: SqlParams = []): Promise<T[]> {
    return this.db.prepare(sql).all(...params) as T[];
  }

  transaction<T>(fn: () => Promise<T>): Promise<T> {
    return this.tx.run(fn);
  }

  async close(): Promise<void> {
    await this.tx.idle();
    this.db.close();
  }
}
