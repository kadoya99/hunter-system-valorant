import { describe, expect, it } from "vitest";
import { buildDaily, deadlineFor, type DailyQuest } from "./daily.ts";
import { initialLevels } from "./daily.ts";
import { dueReminders } from "./reminders.ts";

let n = 0;
const ids = { next: () => `id-${++n}` };
// 2026-11-06 é sexta. A missão vale até o reset: 06:00 de sábado em São Paulo = 09:00 UTC.
const deadline = deadlineFor("2026-11-06", "America/Sao_Paulo");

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
  it("nada antes das 21:00", () => {
    expect(deadline.toISOString()).toBe("2026-11-07T09:00:00.000Z");
    expect(dueReminders([daily()], sp("20:59"), new Set())).toEqual([]);
  });

  it("21:00 avisa sem puxar a janela; 23:00 puxa a janela", () => {
    const d = daily();
    const r21 = dueReminders([d], sp("21:00"), new Set());
    expect(r21).toHaveLength(1);
    expect(r21[0]!.summon).toBe(false);

    const r23 = dueReminders([d], sp("23:00"), new Set([r21[0]!.key]));
    expect(r23).toHaveLength(1);
    expect(r23[0]!.summon).toBe(true);
  });

  it("o mesmo lembrete não dispara duas vezes", () => {
    const d = daily();
    const first = dueReminders([d], sp("21:05"), new Set());
    expect(dueReminders([d], sp("21:06"), new Set(first.map((r) => r.key)))).toEqual([]);
  });

  it("ligar o PC às 23:30 dá um aviso só (o mais urgente)", () => {
    const r = dueReminders([daily()], sp("23:30"), new Set());
    expect(r).toHaveLength(1);
    expect(r[0]!.summon).toBe(true);
  });

  it("não avisa quest concluída, dia de teste ou depois do reset das 06:00", () => {
    expect(dueReminders([daily({ status: "completed" })], sp("23:00"), new Set())).toEqual([]);
    expect(dueReminders([daily({ penalizable: false })], sp("23:00"), new Set())).toEqual([]);
    expect(dueReminders([daily()], sp("06:00", "2026-11-07"), new Set())).toEqual([]);
  });

  it("avisa quando o dia vira e quanto perde", () => {
    const r = dueReminders([daily()], sp("21:00"), new Set());
    expect(r[0]!.title).toBe("AQUECIMENTO PENDENTE");
    expect(r[0]!.body).toContain("O dia vira às 06:00");
    expect(r[0]!.body).toContain("perde 28 AP e 1 TP");
  });

  it("Kovaaks também avisa; Penalty Quest antiga não", () => {
    expect(dueReminders([daily({ kind: "kovaaks" })], sp("21:00"), new Set())[0]!.title).toBe("KOVAAKS PENDENTE");
    expect(dueReminders([daily({ kind: "penalty" })], sp("21:00"), new Set())).toEqual([]);
  });
});
