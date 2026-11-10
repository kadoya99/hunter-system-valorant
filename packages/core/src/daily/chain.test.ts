import { describe, expect, it } from "vitest";
import { buildDaily, buildPenaltyQuest, initialLevels, logProgress, planDailyRewardEvents, type DailyQuest } from "./daily.ts";

let n = 0;
const ids = { next: () => `id-${++n}` };
const now = new Date("2026-11-09T12:00:00Z");
const deadline = new Date("2026-11-10T02:00:00Z");

function daily(): DailyQuest {
  return buildDaily({ playerId: "p", gameDay: "2026-11-09", deadlineAt: deadline, now, levels: initialLevels({}), penalizable: true, ids });
}

const byCode = (d: DailyQuest, code: string) => d.items.find((i) => i.code === code)!;

describe("cadeia obrigatória da Daily", () => {
  it("tem as 3 missões na ordem pedida", () => {
    const d = daily();
    expect(d.sequential).toBe(true);
    expect(d.items.map((i) => [i.group, i.code, i.target])).toEqual([
      [1, "drones", 10],
      [2, "bots_vandal", 5],
      [2, "bots_guardian", 3],
      [2, "bots_sheriff", 2],
      [3, "hard_sheriff", 60],
    ]);
  });

  it("não deixa adiantar item antes do anterior estar completo", () => {
    const d = daily();
    expect(() => logProgress(d, byCode(d, "bots_vandal").id, 1, now)).toThrow(/Termine antes: Range: atirar nos drones/);
    expect(() => logProgress(d, byCode(d, "hard_sheriff").id, 10, now)).toThrow(/Termine antes/);
    const afterDrones = logProgress(d, byCode(d, "drones").id, 10, now);
    expect(() => logProgress(afterDrones, byCode(d, "bots_vandal").id, 5, now)).not.toThrow();
  });

  it("desfazer um item só é possível se o seguinte não começou", () => {
    let d = daily();
    d = logProgress(d, byCode(d, "drones").id, 10, now);
    d = logProgress(d, byCode(d, "bots_vandal").id, 1, now);
    expect(() => logProgress(d, byCode(d, "drones").id, -1, now)).toThrow(/Desfaça primeiro/);
  });

  it("conclui só com tudo completo e dá treino em cada atributo do item", () => {
    let d = daily();
    for (const i of d.items) d = logProgress(d, i.id, i.target, now);
    expect(d.status).toBe("completed");
    const events = planDailyRewardEvents(d, { now, gameDay: "2026-11-09", xpToday: 0, deviceId: "pc", ids, hlc: () => "h", ruleVersion: 1 });
    const tp = Object.fromEntries(events.filter((e) => e.type === "train_granted").map((e) => [e.attribute, e.amount]));
    expect(tp).toEqual({ TRACK: 4, FLICK: 3, XHAIR: 2, REACT: 3, MIND: 2 });
    expect(events.find((e) => e.type === "xp_granted")?.amount).toBe(110);
    expect(events.some((e) => e.type === "attr_granted")).toBe(false); // nunca +1 direto
    expect(events.every((e) => e.reason)).toBe(true);
  });

  it("Penalty Quest não exige ordem e cobra deathmatch de headshot", () => {
    let d = daily();
    d = logProgress(d, byCode(d, "drones").id, 10, now);
    const pq = buildPenaltyQuest({ failed: { ...d, status: "failed" }, penaltyId: "pen", level: 2, gameDay: "2026-11-10", deadlineAt: deadline, now, ids });
    expect(pq.sequential).toBe(false);
    expect(pq.items.at(-1)).toMatchObject({ code: "dm_headshot", target: 2 });
    expect(pq.items.find((i) => i.code === "hard_sheriff")?.target).toBe(30);
  });
});
