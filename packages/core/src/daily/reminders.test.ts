import { describe, expect, it } from "vitest";
import { buildDaily, type DailyQuest } from "./daily.ts";
import { initialLevels } from "./daily.ts";
import { dueReminders } from "./reminders.ts";

let n = 0;
const ids = { next: () => `id-${++n}` };
// 2026-11-06 é sexta. Prazo 23:00 em São Paulo = 02:00 UTC do dia seguinte.
const deadline = new Date("2026-11-07T02:00:00Z");

function daily(over: Partial<DailyQuest> = {}): DailyQuest {
  const d = buildDaily({
    playerId: "p", gameDay: "2026-11-06", deadlineAt: deadline, now: new Date("2026-11-06T10:00:00Z"),
    levels: initialLevels({}), penalizable: true, ids,
  });
  return { ...d, ...over };
}

/** Horário de São Paulo (UTC−3) para Date. */
const sp = (hhmm: string, day = "2026-11-06") => new Date(`${day}T${hhmm}:00-03:00`);

describe("lembretes da Daily Quest", () => {
  it("nada antes das 20:00", () => {
    expect(dueReminders([daily()], sp("19:59"), new Set())).toEqual([]);
  });

  it("20:00 avisa sem puxar a janela; 22:00 puxa a janela", () => {
    const d = daily();
    const r20 = dueReminders([d], sp("20:00"), new Set());
    expect(r20).toHaveLength(1);
    expect(r20[0]!.summon).toBe(false);
    expect(r20[0]!.title).toContain("3h");

    const r22 = dueReminders([d], sp("22:00"), new Set([r20[0]!.key]));
    expect(r22).toHaveLength(1);
    expect(r22[0]!.summon).toBe(true);
  });

  it("o mesmo lembrete não dispara duas vezes", () => {
    const d = daily();
    const first = dueReminders([d], sp("20:05"), new Set());
    expect(dueReminders([d], sp("20:06"), new Set(first.map((r) => r.key)))).toEqual([]);
  });

  it("ligar o PC às 22:30 dá um aviso só (o mais urgente)", () => {
    const r = dueReminders([daily()], sp("22:30"), new Set());
    expect(r).toHaveLength(1);
    expect(r[0]!.summon).toBe(true);
  });

  it("não avisa quest concluída, dia de teste ou prazo vencido", () => {
    expect(dueReminders([daily({ status: "completed" })], sp("22:00"), new Set())).toEqual([]);
    expect(dueReminders([daily({ penalizable: false })], sp("22:00"), new Set())).toEqual([]);
    expect(dueReminders([daily()], sp("00:30", "2026-11-07"), new Set())).toEqual([]);
  });

  it("avisa quanto perde se não concluir", () => {
    const r = dueReminders([daily()], sp("20:00"), new Set());
    expect(r[0]!.title).toBe("AQUECIMENTO · faltam 3h");
    expect(r[0]!.body).toContain("perde 28 AP e 1 TP");
  });

  it("Kovaaks também avisa; Penalty Quest antiga não", () => {
    expect(dueReminders([daily({ kind: "kovaaks" })], sp("21:00"), new Set())[0]!.title).toBe("KOVAAKS · faltam 3h");
    expect(dueReminders([daily({ kind: "penalty" })], sp("21:00"), new Set())).toEqual([]);
  });
});
