import { describe, expect, it } from "vitest";
import { levelFromTotalXp, MAX_LEVEL, totalXpForLevel, xpToNext } from "./curve.ts";
import { applyDailySoftCap, computeQuestReward } from "./rewards.ts";
import { applyRadiantPenalty, averageOf, calculatedRank, rankStatus } from "./ranks.ts";
import { pendingGains, trainingCost } from "./training.ts";
import { DEFAULT_BASELINE, emptyAttributes } from "../attributes.ts";
import { applyEvent, emptyProgression, project } from "./projection.ts";
import type { ProgressionEvent } from "./events.ts";

describe("curva de nível", () => {
  it("bate com a tabela do documento de arquitetura", () => {
    expect(xpToNext(1)).toBe(54);
    expect(xpToNext(10)).toBe(161);
    expect(xpToNext(99)).toBe(3498);
    expect(totalXpForLevel(1)).toBe(0);
    expect(totalXpForLevel(MAX_LEVEL)).toBe(143_209);
  });

  it("sobe de nível exatamente na fronteira", () => {
    expect(levelFromTotalXp(0).level).toBe(1);
    expect(levelFromTotalXp(53).level).toBe(1);
    expect(levelFromTotalXp(54)).toEqual({ level: 2, totalXp: 54, xpIntoLevel: 0, xpForNext: xpToNext(2) });
    const at11 = totalXpForLevel(11);
    expect(levelFromTotalXp(at11 - 1).level).toBe(10);
    expect(levelFromTotalXp(at11).level).toBe(11);
  });

  it("para no nível 100 e guarda o excedente", () => {
    const info = levelFromTotalXp(totalXpForLevel(100) + 500);
    expect(info.level).toBe(100);
    expect(info.xpForNext).toBeNull();
    expect(info.xpIntoLevel).toBe(500);
  });

  it("recusa XP negativo ou fracionado", () => {
    expect(() => levelFromTotalXp(-1)).toThrow(RangeError);
    expect(() => levelFromTotalXp(1.5)).toThrow(RangeError);
  });
});

describe("recompensas", () => {
  it("teto suave diário", () => {
    expect(applyDailySoftCap(40, 0)).toBe(40);
    expect(applyDailySoftCap(40, 380)).toBe(20 + 10); // 20 cabem, 20 rendem metade
    expect(applyDailySoftCap(40, 500)).toBe(20);
  });

  it("quest dá XP, AP e pontos de treino, nunca +1 direto no atributo", () => {
    const r = computeQuestReward({ difficulty: "hard", attribute: "MOVE", secondaryAttribute: null, xpAlreadyToday: 0 });
    expect(r).toEqual({ xp: 80, ap: 20, training: { MOVE: 6 } });
  });

  it("atributo secundário recebe metade do treino", () => {
    const r = computeQuestReward({ difficulty: "medium", attribute: "XHAIR", secondaryAttribute: "PERC", xpAlreadyToday: 0 });
    expect(r.training).toEqual({ XHAIR: 4, PERC: 2 });
    const easy = computeQuestReward({ difficulty: "trivial", attribute: "XHAIR", secondaryAttribute: "PERC", xpAlreadyToday: 0 });
    expect(easy.training).toEqual({ XHAIR: 1, PERC: 1 });
  });
});

describe("evolução por treino", () => {
  it("custo cresce com o atributo (gradual perto do topo)", () => {
    expect(trainingCost(68)).toBe(22);
    expect(trainingCost(78)).toBe(36);
    expect(trainingCost(90)).toBe(65);
    expect(trainingCost(99)).toBe(101);
    expect(() => trainingCost(100)).toThrow(RangeError);
  });

  it("só sobe o atributo treinado, um ponto por dia, e guarda o resto", () => {
    const stats = { ...DEFAULT_BASELINE };
    const training = { ...emptyAttributes(), MOVE: 100 };
    const gains = pendingGains(stats, training, {});
    expect(gains).toEqual([expect.objectContaining({ attribute: "MOVE", from: 68, to: 69, cost: 22 })]);
    expect(pendingGains(stats, training, { MOVE: 1 })).toEqual([]); // já subiu hoje
  });

  it("treino insuficiente não sobe nada", () => {
    expect(pendingGains({ ...DEFAULT_BASELINE }, { ...emptyAttributes(), MOVE: 21 }, {})).toEqual([]);
  });

  it("atributo em 100 não sobe mais", () => {
    expect(pendingGains({ ...DEFAULT_BASELINE, FLICK: 100 }, { ...emptyAttributes(), FLICK: 999 }, {})).toEqual([]);
  });
});

describe("rank do System com penalidade Radiant", () => {
  it("linha de base: média 74,6 → A calculado → B por não ser Radiant", () => {
    expect(averageOf(DEFAULT_BASELINE)).toBe(74.6);
    const st = rankStatus(DEFAULT_BASELINE, false);
    expect(st.calculated).toBe("A");
    expect(st.penaltyApplied).toBe(true);
    expect(st.final).toBe("B");
  });

  it("Radiant remove a penalidade", () => {
    const st = rankStatus(DEFAULT_BASELINE, true);
    expect(st.final).toBe("A");
    expect(st.penaltyApplied).toBe(false);
  });

  it("faixas e piso em E", () => {
    expect(calculatedRank(39.9)).toBe("E");
    expect(calculatedRank(40)).toBe("D");
    expect(calculatedRank(72)).toBe("A");
    expect(calculatedRank(85)).toBe("S");
    expect(applyRadiantPenalty("E", false)).toBe("E");
    expect(applyRadiantPenalty("S", false)).toBe("A");
  });

  it("mostra quanto falta para o próximo rank calculado", () => {
    expect(rankStatus(DEFAULT_BASELINE, false).next).toEqual({ rank: "S", average: 85, missing: 10.4 });
  });
});

describe("projeção do ledger", () => {
  const ev = (type: ProgressionEvent["type"], amount: number, attribute: ProgressionEvent["attribute"] = null): ProgressionEvent => ({
    id: crypto.randomUUID(), playerId: "p", type, amount, attribute, sourceType: "quest", sourceId: "q",
    idempotencyKey: crypto.randomUUID(), occurredAt: "2026-11-06T12:00:00Z", gameDay: "2026-11-06", hlc: "x", deviceId: "d", ruleVersion: 1, reason: null,
  });

  it("soma XP, AP e atributos", () => {
    const s = project([ev("xp_granted", 40), ev("ap_granted", 10), ev("attr_granted", 2, "MOVE"), ev("train_granted", 7, "MOVE"), ev("train_spent", 3, "MOVE"), ev("ap_spent", 4)]);
    expect(s.totalXp).toBe(40);
    expect(s.apBalance).toBe(6);
    expect(s.stats.MOVE).toBe(2);
    expect(s.training.MOVE).toBe(4);
  });

  it("atributo nunca passa de 100 e treino não fica negativo", () => {
    expect(() => project([ev("attr_granted", 100, "FLICK"), ev("attr_granted", 1, "FLICK")])).toThrow(/100/);
    expect(() => applyEvent(emptyProgression(), ev("train_spent", 1, "FLICK"))).toThrow(/insuficiente/);
  });

  it("não permite saldo de AP negativo", () => {
    expect(() => applyEvent(emptyProgression(), ev("ap_spent", 1))).toThrow(/insuficiente/);
  });
});
