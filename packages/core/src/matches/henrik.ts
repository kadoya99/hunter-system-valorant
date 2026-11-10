import type { MatchInput, MatchMode } from "./match.ts";

/**
 * Leitura da resposta da HenrikDev API (v4), endpoint
 * GET /valorant/v4/matches/{region}/{platform}/{name}/{tag}.
 * Não é API oficial da Riot. Só lê o que a resposta traz; o que faltar fica null.
 */
export const HENRIK_BASE = "https://api.henrikdev.xyz";
export const HENRIK_REGIONS = ["br", "latam", "na", "eu", "ap", "kr"] as const;
export type HenrikRegion = (typeof HENRIK_REGIONS)[number];

export function henrikMatchesUrl(region: HenrikRegion, name: string, tag: string, size = 10): string {
  const enc = (s: string) => encodeURIComponent(s.trim());
  return `${HENRIK_BASE}/valorant/v4/matches/${region}/pc/${enc(name)}/${enc(tag)}?size=${size}`;
}

/** Riot ID "Nick#TAG" → { name, tag }. */
export function parseRiotId(riotId: string): { name: string; tag: string } | null {
  const i = riotId.lastIndexOf("#");
  if (i <= 0 || i === riotId.length - 1) return null;
  const name = riotId.slice(0, i).trim();
  const tag = riotId.slice(i + 1).trim();
  if (!name || !tag || name.length > 16 || tag.length > 5) return null;
  return { name, tag };
}

export interface HenrikMatch {
  externalId: string;
  input: MatchInput & { playedAt: string };
}

export interface HenrikParseResult {
  matches: HenrikMatch[];
  /** Partidas ignoradas e o motivo (modo não suportado, incompleta, jogador ausente). */
  skipped: { externalId: string | null; reason: string }[];
}

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === "object" ? (v as J) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);

export function henrikMode(queueId: string | null): MatchMode | null {
  const q = (queueId ?? "").toLowerCase();
  if (q === "competitive") return "competitive";
  if (q === "premier") return "premier";
  if (q === "unrated") return "unrated";
  if (q === "swiftplay") return "swiftplay";
  if (q === "deathmatch") return "deathmatch";
  return null; // spike rush, team deathmatch, custom...: não entram
}

/** Monta as partidas do jogador (nome#tag) a partir da resposta da API. */
export function parseHenrikMatches(json: unknown, name: string, tag: string): HenrikParseResult {
  const out: HenrikParseResult = { matches: [], skipped: [] };
  const me = (p: J) => str(p.name)?.toLowerCase() === name.toLowerCase() && str(p.tag)?.toLowerCase() === tag.toLowerCase();

  for (const raw of arr(obj(json).data)) {
    const m = obj(raw);
    const meta = obj(m.metadata);
    const id = str(meta.match_id);
    if (!id) {
      out.skipped.push({ externalId: null, reason: "partida sem id" });
      continue;
    }
    if (meta.is_completed === false) {
      out.skipped.push({ externalId: id, reason: "partida não terminou" });
      continue;
    }
    const mode = henrikMode(str(obj(meta.queue).id));
    if (!mode) {
      out.skipped.push({ externalId: id, reason: `modo não avaliado (${str(obj(meta.queue).id) ?? "?"})` });
      continue;
    }
    const players = arr(m.players).map(obj);
    const p = players.find(me);
    if (!p) {
      out.skipped.push({ externalId: id, reason: "jogador não encontrado na partida" });
      continue;
    }
    const s = obj(p.stats);
    const kills = int(s.kills) ?? 0;
    const deaths = int(s.deaths) ?? 0;
    const assists = int(s.assists) ?? 0;

    const team = arr(m.teams).map(obj).find((t) => str(t.team_id) === str(p.team_id));
    const roundsWon = team ? int(obj(team.rounds).won) : null;
    const roundsLost = team ? int(obj(team.rounds).lost) : null;
    const roundCount = roundsWon != null && roundsLost != null && roundsWon + roundsLost > 0 ? roundsWon + roundsLost : arr(m.rounds).length || null;

    let result: MatchInput["result"];
    if (team) result = team.won === true ? "win" : roundsWon != null && roundsWon === roundsLost ? "draw" : "loss";
    else result = kills >= Math.max(...players.map((x) => int(obj(x.stats).kills) ?? 0)) ? "win" : "loss"; // deathmatch: mais kills vence

    const score = int(s.score);
    const dealt = int(obj(s.damage).dealt);
    const h = int(s.headshots) ?? 0, b = int(s.bodyshots) ?? 0, l = int(s.legshots) ?? 0;
    const shots = h + b + l;

    // First blood: a primeira kill de cada round.
    const first = new Map<number, { t: number; killer: string | null }>();
    for (const k of arr(m.kills).map(obj)) {
      const r = int(k.round), t = int(k.time_in_round_in_ms);
      if (r == null || t == null) continue;
      const cur = first.get(r);
      if (!cur || t < cur.t) first.set(r, { t, killer: str(obj(k.killer).puuid) });
    }
    const puuid = str(p.puuid);
    const firstBloods = mode === "deathmatch" || first.size === 0 ? null : [...first.values()].filter((f) => f.killer === puuid).length;

    out.matches.push({
      externalId: id,
      input: {
        playedAt: str(meta.started_at) ?? new Date().toISOString(),
        mode,
        map: str(obj(meta.map).name) ?? "?",
        agent: str(obj(p.agent).name) ?? "?",
        result,
        kills, deaths, assists,
        roundsWon: mode === "deathmatch" ? null : roundsWon,
        roundsLost: mode === "deathmatch" ? null : roundsLost,
        acs: score != null && roundCount && mode !== "deathmatch" ? Math.round(score / roundCount) : null,
        adr: dealt != null && roundCount && mode !== "deathmatch" ? Math.round(dealt / roundCount) : null,
        hsPct: shots > 0 ? Math.round((h / shots) * 1000) / 10 : null,
        firstBloods,
        clutches: null, // a API não marca clutch: fica em branco, não é inventado
        notes: "Importada da HenrikDev API",
      },
    });
  }
  return out;
}

/** Mensagem de erro da API em português. */
export function henrikErrorMessage(status: number, body: string): string {
  let detail = "";
  try {
    const e = obj(arr(obj(JSON.parse(body)).errors)[0]);
    detail = str(e.message) ?? "";
  } catch {
    /* corpo não é JSON */
  }
  if (status === 401) return "Chave da API ausente ou inválida. Confira a chave salva.";
  if (status === 403) return "Chave da API inválida ou sem permissão.";
  if (status === 404) return "Conta não encontrada. Confira o nick#tag e a região.";
  if (status === 429) return "Limite de pedidos da API atingido. Tente de novo em alguns minutos.";
  return `A API respondeu ${status}${detail ? `: ${detail}` : ""}.`;
}
