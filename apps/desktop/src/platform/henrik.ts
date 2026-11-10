import { DomainError, henrikErrorMessage, henrikMatchesUrl, parseRiotId, type HenrikRegion } from "@hunter/core";

interface HttpResponse {
  status: number;
  body: string;
}

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** No app instalado o pedido sai pelo Rust (sem CORS); no navegador de teste, fetch direto. */
async function get(url: string, apiKey: string): Promise<HttpResponse> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<HttpResponse>("henrik_get", { url, apiKey });
  }
  const r = await fetch(url, { headers: { Authorization: apiKey } });
  return { status: r.status, body: await r.text() };
}

const fail = (msg: string) => new DomainError("henrik_error", msg);

/** Baixa as últimas partidas do jogador. Lança Error com mensagem pronta para a tela. */
export async function fetchHenrikMatches(riotId: string, region: HenrikRegion, apiKey: string): Promise<unknown> {
  const id = parseRiotId(riotId);
  if (!id) throw fail("Salve o seu Riot ID no formato Nick#TAG");
  if (!apiKey) throw fail("Salve a chave da HenrikDev API antes de importar");
  let res: HttpResponse;
  try {
    res = await get(henrikMatchesUrl(region, id.name, id.tag, 10), apiKey);
  } catch (e) {
    throw fail(typeof e === "string" ? e : e instanceof Error ? e.message : "Sem conexão com a API");
  }
  if (res.status !== 200) throw fail(henrikErrorMessage(res.status, res.body));
  try {
    return JSON.parse(res.body);
  } catch {
    throw fail("A API devolveu uma resposta que não é JSON");
  }
}
