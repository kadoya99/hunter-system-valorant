import { useState, type FormEvent } from "react";
import { HENRIK_REGIONS, MIN_MATCHES_FOR_RANK_UP, type Dashboard, type HenrikRegion } from "@hunter/core";
import { num } from "./labels.ts";

const REGION_LABEL: Record<HenrikRegion, string> = { br: "Brasil", latam: "América Latina", na: "América do Norte", eu: "Europa", ap: "Ásia-Pacífico", kr: "Coreia" };

interface Props {
  d: Dashboard;
  busy: boolean;
  onSave: (input: { riotId: string; region: HenrikRegion; apiKey: string; rankGate: boolean }) => Promise<boolean>;
  onImport: () => void;
}

/** Integração com a HenrikDev API e trava de rank. */
export function TrackerPanel({ d, busy, onSave, onImport }: Props) {
  const i = d.integration;
  const [riotId, setRiotId] = useState(i.riotId);
  const [region, setRegion] = useState<HenrikRegion>(i.region);
  const [apiKey, setApiKey] = useState("");
  const [gate, setGate] = useState(i.rankGate);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (await onSave({ riotId, region, apiKey, rankGate: gate })) setApiKey("");
  }

  return (
    <section className="holo holo-focus">
      <div className="tag">[ Importar do Valorant ]</div>
      <p className="mt-1 text-xs text-muted">
        Puxa as últimas 10 partidas pela HenrikDev API (não oficial da Riot). Partida já importada não entra de novo. Clutch não vem da API.
      </p>
      <form className="mt-3 grid gap-2.5 sm:grid-cols-2" onSubmit={submit}>
        <label className="grid gap-1 text-xs text-muted">Riot ID
          <input className="field" value={riotId} onChange={(e) => setRiotId(e.target.value)} placeholder="Nick#TAG" maxLength={23} />
        </label>
        <label className="grid gap-1 text-xs text-muted">Região
          <select className="field" value={region} onChange={(e) => setRegion(e.target.value as HenrikRegion)}>
            {HENRIK_REGIONS.map((r) => <option key={r} value={r}>{REGION_LABEL[r]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted sm:col-span-2">
          Chave da HenrikDev API {i.hasKey && <span className="text-ok">(salva · deixe em branco para manter)</span>}
          <input className="field" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={i.hasKey ? "••••••••" : "HDEV-..."} />
        </label>
        <label className="flex items-center gap-2 text-xs sm:col-span-2">
          <input type="checkbox" checked={gate} onChange={(e) => setGate(e.target.checked)} />
          Trava de rank: só subir se as partidas recentes não piorarem (mínimo {MIN_MATCHES_FOR_RANK_UP} partidas)
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button className="btn btn-ghost" disabled={busy}>Salvar</button>
          <button type="button" className="btn btn-primary" disabled={busy || !i.riotId || !i.hasKey} onClick={onImport}>
            Importar últimas partidas
          </button>
        </div>
      </form>
      <p className="mt-2 text-[11px] text-muted">
        {i.lastImportAt ? `Última importação: ${new Date(i.lastImportAt).toLocaleString("pt-BR")}` : "Nenhuma importação ainda."}
        {" "}A chave fica só neste PC. Pegue a sua no Discord da HenrikDev, canal #get-a-key.
      </p>
    </section>
  );
}

const VERDICT: Record<Dashboard["progress"]["verdict"], { text: string; color: string }> = {
  improved: { text: "MELHOROU", color: "var(--color-ok)" },
  stable: { text: "ESTÁVEL", color: "var(--color-ink)" },
  declined: { text: "PIOROU", color: "var(--color-holo)" },
  insufficient: { text: "POUCAS PARTIDAS", color: "var(--color-muted)" },
};

/** Últimas N partidas contra as N anteriores. */
export function ProgressPanel({ d }: { d: Dashboard }) {
  const p = d.progress;
  const v = VERDICT[p.verdict];
  return (
    <section className="holo">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="tag">[ Evolução nas partidas ]</div>
        <b className="display text-lg" style={{ color: v.color }}>{v.text}</b>
      </div>
      {p.verdict === "insufficient" ? (
        <p className="mt-2 text-sm text-muted">Precisa de pelo menos 6 partidas (sem contar deathmatch) para comparar. Você tem {p.counted}.</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted">Últimas {p.window} partidas contra as {p.window} anteriores.</p>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {p.metrics.map((m) => (
              <div key={m.key} className="text-center">
                <div className="text-[10px] uppercase tracking-widest text-muted">{m.label}</div>
                <div className="display text-xl font-bold">{num(m.recent)}</div>
                <div className="text-[11px]" style={{ color: m.trend === "up" ? "var(--color-ok)" : m.trend === "down" ? "var(--color-holo)" : "var(--color-muted)" }}>
                  {m.delta == null ? "—" : `${m.delta > 0 ? "▲ +" : m.delta < 0 ? "▼ " : "= "}${num(m.delta)}`} <span className="text-muted">antes {num(m.previous)}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {d.rankHold && (
        <p className="mt-3 border-t border-[var(--line)] pt-2 text-xs" style={{ color: "var(--color-danger)" }}>
          Rank {d.rankHold.target} segurado: {d.rankHold.gate.reason}.
        </p>
      )}
    </section>
  );
}
