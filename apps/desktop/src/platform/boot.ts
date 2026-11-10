import { HunterSystem, systemClock, uuidGenerator } from "@hunter/core";
import { migrate, SqliteStore, type SqlDriver } from "@hunter/db";

export type RuntimeMode = "tauri" | "browser";

export interface Runtime {
  system: HunterSystem;
  mode: RuntimeMode;
}

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function deviceId(): string {
  try {
    const saved = localStorage.getItem("hunter.deviceId");
    if (saved) return saved;
    const id = uuidGenerator.next();
    localStorage.setItem("hunter.deviceId", id);
    return id;
  } catch {
    return "device-unknown";
  }
}

/** Escolhe o driver, aplica migrações e monta o Core. */
export async function boot(): Promise<Runtime> {
  const mode: RuntimeMode = isTauri() ? "tauri" : "browser";
  let driver: SqlDriver;
  if (mode === "tauri") {
    const { TauriSqliteDriver } = await import("./tauriDriver.ts");
    driver = new TauriSqliteDriver();
  } else {
    const { BrowserSqliteDriver } = await import("./browserDriver.ts");
    driver = await BrowserSqliteDriver.create();
  }
  await migrate(driver);
  const system = new HunterSystem({ store: new SqliteStore(driver), clock: systemClock, ids: uuidGenerator, deviceId: deviceId() });
  return { system, mode };
}
