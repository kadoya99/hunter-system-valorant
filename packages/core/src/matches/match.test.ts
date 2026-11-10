import { describe, expect, it } from "vitest";
import { evaluateMatch, summarizeMatches, validateMatch, type Match, type MatchInput } from "./match.ts";
import { pickSpecial, pickWeekly } from "../quests/valorantQuests.ts";
import { DEFAULT_BASELINE } from "../attributes.ts";

// K/D 1,00, vitória, sem estatística opcional: não bate nenhum critério.
const base: MatchInput = { mode: "competitive", map: "Ascent", agent: "Jett", result: "win", kills: 15, deaths: 15, assists: 4 };

describe("avaliação de partida", () => {
  it("partida mediana não dá treino", () => {
    expect(evaluateMatch(base)).toEqual([]);
  });

  it("cada critério atingido vira treino no atributo certo, com motivo", () => {
    const g = evaluateMatch({ ...base, kills: 26, deaths: 18, hsPct: 31, acs: 270, assists: 8, clutches: 1 });
    const by = (a: string) => g.filter((x) => x.attribute === a).reduce((s, x) => s + x.tp, 0);
    expect(by("XHAIR")).toBe(3);
    expect(by("FLICK")).toBe(2);
    expect(by("REACT")).toBe(1);
    expect(by("SENSE")).toBe(2);
    expect(by("TEAM")).toBe(2);
    expect(by("UTIL")).toBe(1);
    expect(by("MIND")).toBe(2);
    expect(by("MOVE")).toBe(0);
    expect(g.every((x) => x.reason.includes("Jett em Ascent"))).toBe(true);
  });

  it("campo vazio não conta (nada é inventado)", () => {
    expect(evaluateMatch({ ...base, hsPct: null, acs: null }).length).toBe(0);
  });

  it("deathmatch só avalia headshot", () => {
    expect(evaluateMatch({ ...base, mode: "deathmatch", kills: 40, deaths: 10, hsPct: 35 })).toEqual([
      expect.objectContaining({ attribute: "XHAIR", tp: 1 }),
    ]);
  });

  it("recusa número impossível", () => {
    expect(() => validateMatch({ ...base, hsPct: 120 })).toThrow(/HS%/);
    expect(() => validateMatch({ ...base, kills: -1 })).toThrow(/inválido/);
    expect(() => validateMatch({ ...base, map: " " })).toThrow(/mapa/);
  });

  it("resumo calcula K/D, médias e consistência sem contar deathmatch", () => {
    const mk = (o: Partial<Match>): Match => ({
      id: "m", playerId: "p", playedAt: "", createdAt: "", notes: "", roundsWon: null, roundsLost: null, acs: null, hsPct: null,
      adr: null, firstBloods: null, clutches: null, ...base, ...o,
    }) as Match;
    const s = summarizeMatches([
      mk({ kills: 20, deaths: 10, acs: 250, result: "win" }),
      mk({ kills: 10, deaths: 20, acs: 150, result: "loss" }),
      mk({ kills: 15, deaths: 15, acs: 200, result: "win" }),
      mk({ mode: "deathmatch", kills: 50, deaths: 5 }),
    ]);
    expect(s).toMatchObject({ matches: 3, wins: 2, winRate: 67, kd: 1, avgAcs: 200, acsSpread: 41 });
  });
});

describe("missões geradas pelo System", () => {
  it("semanais priorizam os 3 atributos mais baixos", () => {
    // Linha de base: MOVE 68, XHAIR 70, UTIL 70 são os menores.
    const picks = pickWeekly(DEFAULT_BASELINE, "2026-11-09");
    expect(picks.map((p) => p.attribute)).toEqual(["MOVE", "XHAIR", "UTIL"]);
    expect(pickWeekly(DEFAULT_BASELINE, "2026-11-09")).toEqual(picks); // determinístico na semana
  });

  it("desafio especial respeita o nível liberado e não repete o já feito", () => {
    expect(pickSpecial(DEFAULT_BASELINE, 1, new Set())?.code).toBe("s_move_1");
    expect(pickSpecial(DEFAULT_BASELINE, 10, new Set())?.code).toBe("s_move_2");
    expect(pickSpecial(DEFAULT_BASELINE, 1, new Set(["s_move_1"]))?.code).toBe("s_xhair_1");
  });
});
