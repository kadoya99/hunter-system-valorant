import { describe, expect, it } from "vitest";
import { kovaaksFor } from "./catalog.ts";
import {
  buildDaily,
  buildKovaaks,
  dailyAp,
  failDaily,
  initialLevels,
  logProgress,
  planDailyRewardEvents,
  planFailureEvents,
  streakOf,
  streakView,
  type DailyQuest,
} from "./daily.ts";
import { zonedTimeToUtc } from "../time.ts";

let n = 0;
const ids = { next: () => `id-${++n}` };
const TZ = "America/Sao_Paulo";
/** Horário de São Paulo (UTC−3). */
const sp = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00-03:00`);

function kovaaks(day = "2026-11-20", over: Partial<DailyQuest> = {}): DailyQuest {
  return {
    ...buildKovaaks({
      playerId: "p", gameDay: day, now: sp(day, "08:00"), penalizable: true, ids,
      unlockAt: zonedTimeToUtc(day, 19 * 60, TZ), deadlineAt: sp(day, "23:00"),
    }),
    ...over,
  };
}

function warmup(day: string, over: Partial<DailyQuest> = {}): DailyQuest {
  return {
    ...buildDaily({ playerId: "p", gameDay: day, deadlineAt: sp(day, "23:00"), now: sp(day, "08:00"), levels: initialLevels({}), penalizable: true, ids }),
    ...over,
  };
}

describe("rodízio do Kovaaks", () => {
  it("20/11/2026 é o dia 4 (Spray) e 21/11 volta para o dia 1 (Tracking)", () => {
    expect(kovaaksFor("2026-11-20")).toEqual({ cycleDay: 4, code: "kovaaks_spray" });
    expect(kovaaksFor("2026-11-21")).toEqual({ cycleDay: 1, code: "kovaaks_tracking" });
  });

  it("segue Tracking → Flick Tracking → Flick and Spray → Spray e repete", () => {
    const days = ["2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25"];
    expect(days.map((d) => kovaaksFor(d).code)).toEqual([
      "kovaaks_tracking", "kovaaks_flick_tracking", "kovaaks_flick_spray", "kovaaks_spray", "kovaaks_tracking",
    ]);
    // Para trás também fecha o ciclo: 17/11 foi dia 1, 19/11 dia 3.
    expect(kovaaksFor("2026-11-17").cycleDay).toBe(1);
    expect(kovaaksFor("2026-11-19").code).toBe("kovaaks_flick_spray");
  });

  it("vira junto com o ano", () => {
    // 2026-12-31 está 40 dias depois do dia 1 → dia 1; 2027-01-01 → dia 2.
    expect(kovaaksFor("2026-12-31").cycleDay).toBe(1);
    expect(kovaaksFor("2027-01-01").cycleDay).toBe(2);
  });

  it("a tarefa do dia tem o treino do rodízio, sem ordem de cadeia", () => {
    const k = kovaaks("2026-11-20");
    expect(k.kind).toBe("kovaaks");
    expect(k.title).toBe("Kovaaks · dia 4 de 4");
    expect(k.items).toHaveLength(1);
    expect(k.items[0]).toMatchObject({ code: "kovaaks_spray", label: "Kovaaks: Spray", unit: "minutes", target: 15 });
  });
});

describe("Kovaaks libera às 19:00", () => {
  it("unlockAt é 19:00 no fuso do jogador", () => {
    expect(kovaaks("2026-11-20").unlockAt).toBe("2026-11-20T22:00:00.000Z");
  });

  it("recusa progresso às 18:59 e aceita às 19:00", () => {
    const k = kovaaks("2026-11-20");
    const item = k.items[0]!;
    expect(() => logProgress(k, item.id, 5, sp("2026-11-20", "18:59"))).toThrow(/19:00/);
    expect(logProgress(k, item.id, 5, sp("2026-11-20", "19:00")).items[0]!.progress).toBe(5);
  });

  it("o aquecimento não tem horário de liberar", () => {
    const d = warmup("2026-11-20");
    expect(d.unlockAt).toBeNull();
    expect(() => logProgress(d, d.items[0]!.id, 1, sp("2026-11-20", "08:00"))).not.toThrow();
  });

  it("concluído dá 40 XP, 10 AP e 3 TP no atributo do treino", () => {
    let k = kovaaks("2026-11-21");
    k = logProgress(k, k.items[0]!.id, 15, sp("2026-11-21", "20:00"));
    expect(k.status).toBe("completed");
    const ev = planDailyRewardEvents(k, { now: sp("2026-11-21", "20:00"), gameDay: "2026-11-21", xpToday: 0, deviceId: "pc", ids, hlc: () => "h", ruleVersion: 1 });
    expect(ev.find((e) => e.type === "xp_granted")?.amount).toBe(40);
    expect(ev.find((e) => e.type === "ap_granted")?.amount).toBe(10);
    expect(ev.filter((e) => e.type === "train_granted").map((e) => [e.attribute, e.amount])).toEqual([["TRACK", 3]]);
  });
});

describe("falha desconta AP e TP (sem Penalty Zone)", () => {
  const ctx = (apBalance: number, training: Partial<Record<string, number>> = {}) => ({
    now: sp("2026-11-21", "08:00"), gameDay: "2026-11-21", apBalance, training, deviceId: "pc", ids, hlc: () => "h", ruleVersion: 1,
  });

  it("aquecimento: perde os 28 AP que daria e 1 TP em cada atributo do que faltou", () => {
    let d = warmup("2026-11-20");
    d = logProgress(d, d.items[0]!.id, 10, sp("2026-11-20", "09:00")); // drones (Tracking) feito
    const ev = planFailureEvents(failDaily(d, sp("2026-11-20", "23:00")), ctx(100, { TRACK: 5, FLICK: 5, XHAIR: 5, REACT: 5, MIND: 5 }));
    expect(dailyAp(d)).toBe(28);
    expect(ev.filter((e) => e.type === "ap_spent").map((e) => e.amount)).toEqual([28]);
    // Vandal e Sheriff são Flick: desconta 1 só, não 2. Tracking foi feito, Mentalidade não é de missão.
    expect(ev.filter((e) => e.type === "train_spent").map((e) => [e.attribute, e.amount])).toEqual([["FLICK", 1], ["XHAIR", 1], ["REACT", 1]]);
    expect(ev.some((e) => e.type === "attr_granted")).toBe(false);
    expect(ev.every((e) => e.reason === "Aquecimento não concluído (2026-11-20)")).toBe(true);
  });

  it("Kovaaks: perde 10 AP e 1 TP no atributo do treino do dia", () => {
    const ev = planFailureEvents(failDaily(kovaaks("2026-11-21"), sp("2026-11-21", "23:00")), ctx(50, { TRACK: 2 }));
    expect(ev.map((e) => [e.type, e.attribute, e.amount])).toEqual([["ap_spent", null, 10], ["train_spent", "TRACK", 1]]);
  });

  it("nada fica negativo: desconta só o que existe", () => {
    const ev = planFailureEvents(failDaily(warmup("2026-11-20"), sp("2026-11-20", "23:00")), ctx(7, { FLICK: 1 }));
    expect(ev.map((e) => [e.type, e.attribute, e.amount])).toEqual([["ap_spent", null, 7], ["train_spent", "FLICK", 1]]);
    expect(planFailureEvents(failDaily(warmup("2026-11-20"), sp("2026-11-20", "23:00")), ctx(0))).toEqual([]);
  });

  it("dia de teste não desconta nada", () => {
    const d = failDaily(warmup("2026-11-20", { penalizable: false }), sp("2026-11-20", "23:00"));
    expect(planFailureEvents(d, ctx(100, { FLICK: 9 }))).toEqual([]);
  });

  it("chave de idempotência por missão: a mesma falha não desconta duas vezes", () => {
    const d = failDaily(warmup("2026-11-20"), sp("2026-11-20", "23:00"));
    const keys = planFailureEvents(d, ctx(100, { FLICK: 3, XHAIR: 3, REACT: 3, TRACK: 3 })).map((e) => e.idempotencyKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every((k) => k.startsWith(`daily:${d.id}:failed:`))).toBe(true);
  });
});

describe("sequência de dias", () => {
  const today = "2026-11-20";
  const w = (day: string, status: DailyQuest["status"]) => warmup(day, { status });
  const k = (day: string, status: DailyQuest["status"]) => kovaaks(day, { status });

  it("conta dias seguidos concluídos; hoje em aberto não quebra", () => {
    const list = [w("2026-11-17", "completed"), w("2026-11-18", "completed"), w("2026-11-19", "completed"), w(today, "active")];
    expect(streakOf(list, "daily", today)).toEqual({ streak: 3, best: 3, broken: false });
  });

  it("falha zera e marca como quebrada (vermelho)", () => {
    const list = [w("2026-11-17", "completed"), w("2026-11-18", "completed"), w("2026-11-19", "failed"), w(today, "active")];
    expect(streakOf(list, "daily", today)).toEqual({ streak: 0, best: 2, broken: true });
  });

  it("concluir de novo depois da falha volta a contar", () => {
    const list = [w("2026-11-18", "failed"), w("2026-11-19", "completed"), w(today, "completed")];
    expect(streakOf(list, "daily", today)).toEqual({ streak: 2, best: 2, broken: false });
  });

  it("dia de recuperação não soma nem quebra; dia sem missão quebra", () => {
    expect(streakOf([w("2026-11-18", "completed"), w("2026-11-19", "excused"), w(today, "completed")], "daily", today).streak).toBe(2);
    expect(streakOf([w("2026-11-17", "completed"), w(today, "completed")], "daily", today)).toMatchObject({ streak: 1, best: 1 });
  });

  it("aquecimento e Kovaaks têm sequências separadas", () => {
    const list = [w("2026-11-19", "completed"), k("2026-11-19", "failed"), w(today, "completed"), k(today, "completed")];
    expect(streakOf(list, "daily", today).streak).toBe(2);
    expect(streakOf(list, "kovaaks", today)).toEqual({ streak: 1, best: 1, broken: false });
  });

  it("calendário de 28 dias marca concluído, falhou e hoje", () => {
    const v = streakView([w("2026-11-18", "completed"), w("2026-11-19", "failed"), w(today, "active")], "daily", today);
    expect(v.days).toHaveLength(28);
    expect(v.days.slice(-3).map((x) => x.mark)).toEqual(["done", "failed", "today"]);
    expect(v.totalDone).toBe(1);
  });
});
