import { describe, expect, it } from "vitest";
import { henrikErrorMessage, henrikMatchesUrl, parseHenrikMatches, parseRiotId } from "./henrik.ts";
import { compareRecent, rankGate } from "./progress.ts";
import type { Match } from "./match.ts";

/** Uma partida no formato v4 da HenrikDev, só com os campos que o app lê. */
export function henrikMatch(o: {
  id: string; queue?: string; completed?: boolean; startedAt?: string; won?: boolean; roundsWon?: number; roundsLost?: number;
  kills?: number; deaths?: number; assists?: number; score?: number; dealt?: number; hs?: number; body?: number; legs?: number;
}) {
  const rw = o.roundsWon ?? 13, rl = o.roundsLost ?? 8;
  return {
    metadata: {
      match_id: o.id, map: { id: "m", name: "Ascent" }, started_at: o.startedAt ?? "2026-11-08T20:00:00.000Z",
      queue: { id: o.queue ?? "competitive", name: "Competitive", mode_type: "Standard" }, is_completed: o.completed ?? true,
    },
    players: [
      {
        puuid: "me", name: "Irmao", tag: "BR1", team_id: "Red", agent: { id: "a", name: "Jett" },
        stats: {
          score: o.score ?? 5250, kills: o.kills ?? 20, deaths: o.deaths ?? 15, assists: o.assists ?? 4,
          headshots: o.hs ?? 30, bodyshots: o.body ?? 60, legshots: o.legs ?? 10, damage: { dealt: o.dealt ?? 3360, received: 2000 },
        },
      },
      { puuid: "x", name: "Outro", tag: "000", team_id: "Blue", agent: { name: "Sage" }, stats: { kills: 10, deaths: 20, assists: 2 } },
    ],
    teams: [
      { team_id: "Red", won: o.won ?? true, rounds: { won: rw, lost: rl } },
      { team_id: "Blue", won: !(o.won ?? true), rounds: { won: rl, lost: rw } },
    ],
    rounds: Array.from({ length: rw + rl }, (_, i) => ({ id: i })),
    kills: [
      { round: 0, time_in_round_in_ms: 5000, killer: { puuid: "me" } },
      { round: 0, time_in_round_in_ms: 9000, killer: { puuid: "x" } },
      { round: 1, time_in_round_in_ms: 3000, killer: { puuid: "x" } },
      { round: 2, time_in_round_in_ms: 4000, killer: { puuid: "me" } },
    ],
  };
}

describe("HenrikDev: leitura das partidas", () => {
  it("monta URL e Riot ID", () => {
    expect(henrikMatchesUrl("br", "Irmão Top", "BR1")).toBe("https://api.henrikdev.xyz/valorant/v4/matches/br/pc/Irm%C3%A3o%20Top/BR1?mode=competitive&size=10");
    expect(parseRiotId("Irmao#BR1")).toEqual({ name: "Irmao", tag: "BR1" });
    expect(parseRiotId("semtag")).toBeNull();
    expect(parseRiotId("#BR1")).toBeNull();
  });

  it("calcula ACS, ADR, HS% e first bloods a partir da resposta", () => {
    const r = parseHenrikMatches({ data: [henrikMatch({ id: "m1" })] }, "irmao", "br1");
    expect(r.skipped).toEqual([]);
    expect(r.matches[0]).toEqual({
      externalId: "m1",
      input: expect.objectContaining({
        mode: "competitive", map: "Ascent", agent: "Jett", result: "win", kills: 20, deaths: 15, assists: 4,
        roundsWon: 13, roundsLost: 8, acs: 250, adr: 160, hsPct: 30, firstBloods: 2, clutches: null,
      }),
    });
  });

  it("ignora modo extra, partida incompleta e partida sem o jogador", () => {
    const r = parseHenrikMatches({ data: [
      henrikMatch({ id: "a", queue: "spikerush" }),
      henrikMatch({ id: "b", completed: false }),
      henrikMatch({ id: "c" }),
      henrikMatch({ id: "d", queue: "unrated" }),
      henrikMatch({ id: "e", queue: "deathmatch" }),
    ] }, "Fulano", "000");
    expect(r.matches).toEqual([]);
    expect(r.skipped.map((s) => s.reason)).toEqual([
      "não é competitivo (spikerush)", "partida não terminou", "jogador não encontrado na partida",
      "não é competitivo (unrated)", "não é competitivo (deathmatch)",
    ]);
  });

  it("resposta estranha não quebra", () => {
    expect(parseHenrikMatches(null, "a", "b")).toEqual({ matches: [], skipped: [] });
    expect(parseHenrikMatches({ data: "x" }, "a", "b").matches).toEqual([]);
  });

  it("erros da API em português", () => {
    expect(henrikErrorMessage(403, "{}")).toMatch(/inválida/);
    expect(henrikErrorMessage(401, "{}")).toMatch(/ausente ou inválida/);
    expect(henrikErrorMessage(404, "")).toMatch(/nick#tag/);
    expect(henrikErrorMessage(500, JSON.stringify({ errors: [{ code: 1, message: "boom" }] }))).toBe("A API respondeu 500: boom.");
  });
});

describe("comparação das partidas e trava de rank", () => {
  let n = 0;
  const mk = (kills: number, deaths: number, acs: number, hs: number, adr: number): Match => ({
    id: `m${++n}`, playerId: "p", externalId: null, source: "manual", playedAt: `2026-11-${String(n).padStart(2, "0")}T00:00:00Z`,
    mode: "competitive", map: "Bind", agent: "Raze", result: "win", kills, deaths, assists: 3, roundsWon: null, roundsLost: null,
    acs, hsPct: hs, adr, firstBloods: null, clutches: null, notes: "", createdAt: "",
  });

  it("poucas partidas: sem veredito e rank travado", () => {
    n = 0;
    const c = compareRecent([mk(20, 15, 250, 25, 150), mk(20, 15, 250, 25, 150)]);
    expect(c.verdict).toBe("insufficient");
    expect(rankGate(c)).toMatchObject({ allowed: false, reason: expect.stringMatching(/2\/10/) });
  });

  it("melhorou: libera; piorou: segura", () => {
    n = 0;
    const old = Array.from({ length: 10 }, () => mk(15, 15, 200, 20, 130));
    const better = Array.from({ length: 10 }, () => mk(20, 14, 240, 25, 150));
    const up = compareRecent([...old, ...better]);
    expect(up.verdict).toBe("improved");
    expect(up.metrics.find((m) => m.key === "kd")).toMatchObject({ recent: 1.43, previous: 1, trend: "up" });
    expect(rankGate(up).allowed).toBe(true);

    n = 0;
    const good = Array.from({ length: 10 }, () => mk(20, 14, 240, 25, 150));
    const worse = Array.from({ length: 10 }, () => mk(15, 15, 200, 20, 130));
    const down = compareRecent([...good, ...worse]);
    expect(down.verdict).toBe("declined");
    expect(rankGate(down).allowed).toBe(false);
  });

  it("usa no máximo as 10 + 10 mais recentes e ignora deathmatch", () => {
    n = 0;
    const ms = Array.from({ length: 30 }, () => mk(20, 15, 250, 25, 150));
    ms.push({ ...mk(50, 1, 900, 90, 500), mode: "deathmatch" });
    const c = compareRecent(ms);
    expect(c).toMatchObject({ window: 10, counted: 30, verdict: "stable" });
  });
});
