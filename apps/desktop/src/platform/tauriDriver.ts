import { invoke } from "@tauri-apps/api/core";
import { TxQueue, type SqlDriver, type SqlParams } from "@hunter/db";

/**
 * Driver que fala com o SQLite do lado Rust (src-tauri/src/db.rs).
 * O Rust mantém UMA conexão, então BEGIN e COMMIT enviados em chamadas
 * separadas caem na mesma transação. Pools de conexão (como o do
 * tauri-plugin-sql) quebrariam isso.
 */
export class TauriSqliteDriver implements SqlDriver {
  private readonly tx = new TxQueue(
    () => this.exec("BEGIN IMMEDIATE"),
    () => this.exec("COMMIT"),
    () => this.exec("ROLLBACK"),
  );

  async exec(sql: string): Promise<void> {
    await invoke("db_exec", { sql });
  }

  run(sql: string, params: SqlParams = []): Promise<{ changes: number }> {
    return invoke("db_run", { sql, params });
  }

  async get<T>(sql: string, params: SqlParams = []): Promise<T | undefined> {
    return ((await invoke<T[]>("db_all", { sql, params })) ?? [])[0];
  }

  all<T>(sql: string, params: SqlParams = []): Promise<T[]> {
    return invoke<T[]>("db_all", { sql, params });
  }

  transaction<T>(fn: () => Promise<T>): Promise<T> {
    return this.tx.run(fn);
  }

  async close(): Promise<void> {
    await this.tx.idle();
  }
}
