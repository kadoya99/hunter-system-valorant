import { describe, expect, it } from "vitest";
import { daysToReachLevel } from "./estimate.ts";
import { totalXpForLevel } from "./curve.ts";


describe("daysToReachLevel", () => {
  it("já está no nível → 0", () => {
    expect(daysToReachLevel(2, 54, 100)).toBe(0);
    expect(daysToReachLevel(1, 0, 100)).toBe(0);
  });

  it("arredonda para cima", () => {
    // nível 2 exige 54 XP. Com 0 XP e 25/dia: 54/25 = 2,16 → 3 dias
    expect(daysToReachLevel(2, 0, 25)).toBe(3);
  });

  it("usa o XP que já tem", () => {
    const alvo = totalXpForLevel(11); // 839
    expect(daysToReachLevel(11, 339, 250)).toBe(Math.ceil((alvo - 339) / 250));
  });

  it("sem média não dá para estimar", () => {
    expect(daysToReachLevel(5, 0, 0)).toBeNull();
    expect(daysToReachLevel(5, 0, -10)).toBeNull();
  });

  it("nível fora do intervalo", () => {
    expect(() => daysToReachLevel(0, 0, 100)).toThrow(RangeError);
    expect(() => daysToReachLevel(101, 0, 100)).toThrow(RangeError);
  });
});
