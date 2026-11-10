import { describe, expect, it } from "vitest";
import { uuidGenerator } from "../ports.ts";
import { gameDayKey } from "../time.ts";
import { uuidv7 } from "../ids.ts";
import { Hlc } from "../hlc.ts";
import { completeStep, createQuest, nextStep, planQuestCompletion, selectNextQuest, startQuest, type Quest } from "./quest.ts";

const now = new Date("2026-11-06T15:00:00Z");
const deps = { now, ids: uuidGenerator };
const base = { playerId: "p1", title: "Treinar counter-strafe", attribute: "MOVE" as const };

const ctx = () => ({
  now, gameDay: "2026-11-06", xpToday: 0, deviceId: "pc", ids: uuidGenerator,
  hlc: () => "h", ruleVersion: 1,
});

describe("createQuest", () => {
  it("cria com padrões sensatos", () => {
    const q = createQuest({ ...base, steps: ["Ler capítulo", " ", "Fazer 2 exercícios"] }, deps);
    expect(q.status).toBe("available");
    expect(q.difficulty).toBe("easy");
    expect(q.steps.map((s) => s.title)).toEqual(["Ler capítulo", "Fazer 2 exercícios"]);
  });

  it("valida entrada", () => {
    expect(() => createQuest({ ...base, title: "   " }, deps)).toThrow(/nome/);
    expect(() => createQuest({ ...base, estMinutes: 0 }, deps)).toThrow(/minutos/);
    expect(() => createQuest({ ...base, mandatory: true }, deps)).toThrow(/prazo/);
    expect(() => createQuest({ ...base, attribute: "LUCK" as never }, deps)).toThrow(/Atributo/);
  });
});

describe("ciclo de vida", () => {
  it("etapa coloca a quest em andamento e nextStep avança", () => {
    const q = createQuest({ ...base, steps: ["A", "B"] }, deps);
    const q2 = completeStep(q, q.steps[0]!.id, now);
    expect(q2.status).toBe("in_progress");
    expect(nextStep(q2)?.title).toBe("B");
  });

  it("concluir gera eventos com chaves determinísticas", () => {
    const q = createQuest({ ...base, difficulty: "medium", secondaryAttribute: "REACT" }, deps);
    const { quest, events } = planQuestCompletion(q, ctx());
    expect(quest.status).toBe("completed");
    expect(events.map((e) => e.idempotencyKey).sort()).toEqual(
      [`quest:${q.id}:completed:ap`, `quest:${q.id}:completed:train:MOVE`, `quest:${q.id}:completed:train:REACT`, `quest:${q.id}:completed:xp`].sort(),
    );
  });

  it("não conclui duas vezes nem quest encerrada", () => {
    const q = createQuest(base, deps);
    const { quest } = planQuestCompletion(q, ctx());
    expect(() => planQuestCompletion(quest, ctx())).toThrow(/já concluída/);
    expect(() => startQuest({ ...q, status: "failed" }, now)).toThrow();
  });
});

describe("selectNextQuest", () => {
  const mk = (over: Partial<Quest>) => ({ ...createQuest(base, deps), ...over });
  it("em andamento > prazo > prioridade > main", () => {
    const a = mk({ title: "sem prazo", priority: 1 });
    const b = mk({ title: "com prazo", dueAt: "2026-11-06T20:00:00Z" });
    const c = mk({ title: "andamento", status: "in_progress" });
    expect(selectNextQuest([a, b, c])?.title).toBe("andamento");
    expect(selectNextQuest([a, b])?.title).toBe("com prazo");
    const m = mk({ title: "main", kind: "main" });
    expect(selectNextQuest([mk({ title: "side" }), m])?.title).toBe("main");
    expect(selectNextQuest([mk({ status: "completed" })])).toBeNull();
  });
});

describe("tempo e ids", () => {
  it("dia do jogo vira no horário de acordar", () => {
    // 05:00Z = 02:00 em São Paulo. Limite 06:00 → ainda é dia 05
    expect(gameDayKey(new Date("2026-11-06T05:00:00Z"), "America/Sao_Paulo", 360)).toBe("2026-11-05");
    // 10:00Z = 07:00 → dia 06
    expect(gameDayKey(new Date("2026-11-06T10:00:00Z"), "America/Sao_Paulo", 360)).toBe("2026-11-06");
  });

  it("uuidv7 tem formato válido e ordena por tempo", () => {
    const a = uuidv7(1_000);
    const b = uuidv7(2_000);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });

  it("HLC é monotônico mesmo com relógio parado ou voltando", () => {
    const h = new Hlc("pc");
    const t1 = h.tick(1000);
    const t2 = h.tick(1000);
    const t3 = h.tick(500);
    expect(t1 < t2 && t2 < t3).toBe(true);
  });
});
