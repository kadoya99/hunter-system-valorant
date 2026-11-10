export type SqlValue = string | number | null;
export type SqlParams = SqlValue[];

/**
 * Contrato mínimo de SQLite. Async de propósito: o plugin do Tauri e o
 * expo-sqlite são assíncronos, então o código dos repositórios não muda
 * entre plataformas.
 */
export interface SqlDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlParams): Promise<{ changes: number }>;
  get<T = Record<string, unknown>>(sql: string, params?: SqlParams): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, params?: SqlParams): Promise<T[]>;
  /** BEGIN IMMEDIATE ... COMMIT, ou ROLLBACK se `fn` lançar. Transações são serializadas. */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
