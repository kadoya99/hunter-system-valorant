import initSqlJs, { type Database } from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { TxQueue, type SqlDriver, type SqlParams } from "@hunter/db";

/**
 * SOMENTE DESENVOLVIMENTO: SQLite em WebAssembly para testar a interface
 * no navegador, fora do Tauri. Os dados ficam só na memória da aba e
 * somem ao recarregar. A interface mostra um aviso quando este modo está ativo.
 */
export class BrowserSqliteDriver implements SqlDriver {
  private readonly tx: TxQueue;

  private constructor(private readonly db: Database) {
    db.exec("PRAGMA foreign_keys = ON;");
    this.tx = new TxQueue(
      async () => void db.exec("BEGIN IMMEDIATE"),
      async () => void db.exec("COMMIT"),
      async () => void db.exec("ROLLBACK"),
    );
  }

  static async create(): Promise<BrowserSqliteDriver> {
    const SQL = await initSqlJs({ locateFile: () => wasmUrl });
    return new BrowserSqliteDriver(new SQL.Database());
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async run(sql: string, params: SqlParams = []): Promise<{ changes: number }> {
    this.db.run(sql, params);
    return { changes: this.db.getRowsModified() };
  }

  async get<T>(sql: string, params: SqlParams = []): Promise<T | undefined> {
    return (await this.all<T>(sql, params))[0];
  }

  async all<T>(sql: string, params: SqlParams = []): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      return rows;
    } finally {
      stmt.free();
    }
  }

  transaction<T>(fn: () => Promise<T>): Promise<T> {
    return this.tx.run(fn);
  }

  async close(): Promise<void> {
    await this.tx.idle();
    this.db.close();
  }
}
