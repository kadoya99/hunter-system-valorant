import { describe, expect, it } from "vitest";
import { finalRank } from "./rankPenalty.ts";

describe("finalRank (penalidade Radiant)", () => {
  it("linha de base do seu irmão: 74,6 sem Radiant → B", () => {
    expect(finalRank(74.6, false)).toBe("B");
  });

  it("Radiant tira a penalidade", () => {
    expect(finalRank(74.6, true)).toBe("A");
  });

  it("fronteiras das faixas", () => {
    expect(finalRank(71.9, true)).toBe("B");
    expect(finalRank(72, true)).toBe("A");
    expect(finalRank(85, true)).toBe("S");
    expect(finalRank(85, false)).toBe("A");
    expect(finalRank(39.9, true)).toBe("E");
    expect(finalRank(40, true)).toBe("D");
  });

  it("E é o piso", () => {
    expect(finalRank(10, false)).toBe("E");
    expect(finalRank(40, false)).toBe("E");
  });

  it("entrada inválida", () => {
    expect(() => finalRank(-1, false)).toThrow(RangeError);
    expect(() => finalRank(101, false)).toThrow(RangeError);
    expect(() => finalRank(Number.NaN, false)).toThrow(RangeError);
  });
});
