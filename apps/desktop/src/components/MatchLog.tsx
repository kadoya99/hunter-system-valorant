import { useState, type FormEvent } from "react";
import { kd, MATCH_MODES, type Dashboard, type MatchInput, type MatchMode, type MatchResult } from "@hunter/core";
import { MAPS, MODE_LABEL, num } from "./labels.ts";

interface Props {
  d: Dashboard;
  busy: boolean;
  onLog: (input: MatchInput) => Promise<boolean>;
}

const empty = { map: "", agent: "", kills: "", deaths: "", assists: "", acs: "", hsPct: "", adr: "", firstBloods: "", clutches: "", notes: "" };
type Fields = typeof empty;

const parseNum = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

/**
 * Lançamento manual de partidas. Tudo que não for preenchido fica vazio
 * e não conta: o System não chuta número.
 */
export function MatchLog({ d, busy, onLog }: Props) {
  const [f, setF] = useState<Fields>(empty);
  const [mode, setMode] = useState<MatchMode>("competitive");
  const [result, setResult] = useState<MatchResult>("win");
  const set = (k: keyof Fields) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const s = d.matchSummary;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await onLog({
      mode, result, map: f.map, agent: f.agent,
      kills: Number(f.kills), deaths: Number(f.deaths), assists: Number(f.assists || 0),
      acs: parseNum(f.acs), hsPct: parseNum(f.hsPct), adr: parseNum(f.adr), firstBloods: parseNum(f.firstBloods), clutches: parseNum(f.clutches), notes: f.notes,
    });
    if (ok) setF((x) => ({ ...empty, map: x.map, agent: x.agent }));
  }

  const stat = (label: string, value: string | number | null) => (
    <div className="text-center">
      <div className="text-[10px] uppercase tracking-widest text-muted">{label}</div>
      <div className="display text-xl font-bold">{value ?? "—"}</div>
    </div>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <form className="holo holo-focus" onSubmit={submit}>
        <div className="tag">[ Lançar partida ]</div>
        <p className="mt-1 text-xs text-muted">Copie da tela de fim de partida ou do tracker. Campo em branco não conta.</p>
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <label className="grid gap-1 text-xs text-muted">Modo
            <select className="field" value={mode} onChange={(e) => setMode(e.target.value as MatchMode)}>
              {MATCH_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted">Resultado
            <select className="field" value={result} onChange={(e) => setResult(e.target.value as MatchResult)}>
              <option value="win">Vitória</option>
              <option value="loss">Derrota</option>
              <option value="draw">Empate</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted">Mapa
            <input className="field" list="maps" value={f.map} onChange={set("map")} required maxLength={30} />
            <datalist id="maps">{MAPS.map((m) => <option key={m} value={m} />)}</datalist>
          </label>
          <label className="grid gap-1 text-xs text-muted">Agente
            <input className="field" value={f.agent} onChange={set("agent")} required maxLength={30} />
          </label>
          <label className="grid gap-1 text-xs text-muted">Kills<input className="field" inputMode="numeric" value={f.kills} onChange={set("kills")} required /></label>
          <label className="grid gap-1 text-xs text-muted">Mortes<input className="field" inputMode="numeric" value={f.deaths} onChange={set("deaths")} required /></label>
          <label className="grid gap-1 text-xs text-muted">Assistências<input className="field" inputMode="numeric" value={f.assists} onChange={set("assists")} /></label>
          <label className="grid gap-1 text-xs text-muted">ACS<input className="field" inputMode="numeric" value={f.acs} onChange={set("acs")} /></label>
          <label className="grid gap-1 text-xs text-muted">HS %<input className="field" inputMode="decimal" value={f.hsPct} onChange={set("hsPct")} /></label>
          <label className="grid gap-1 text-xs text-muted">ADR<input className="field" inputMode="numeric" value={f.adr} onChange={set("adr")} /></label>
          <label className="grid gap-1 text-xs text-muted">First bloods<input className="field" inputMode="numeric" value={f.firstBloods} onChange={set("firstBloods")} /></label>
          <label className="grid gap-1 text-xs text-muted">Clutches<input className="field" inputMode="numeric" value={f.clutches} onChange={set("clutches")} /></label>
          <label className="col-span-2 grid gap-1 text-xs text-muted sm:col-span-3">Observação (opcional)
            <input className="field" value={f.notes} onChange={set("notes")} maxLength={300} placeholder="Ex.: tiltei no segundo half" />
          </label>
        </div>
        <button className="btn btn-primary mt-3" disabled={busy}>Registrar partida</button>
        <details className="mt-3 text-[11px] text-muted">
          <summary className="cursor-pointer">Critérios de avaliação</summary>
          <ul className="mt-1 grid gap-0.5">
            <li>HS% ≥ 30: Crosshair +3 TP (≥ 22: +1)</li>
            <li>K/D ≥ 1,30: Flick +2, Reação +1</li>
            <li>ACS ≥ 250: Game Sense +2 · ADR ≥ 160: Tracking +1</li>
            <li>7+ assistências: Trabalho em equipe +2, Utilitários +1</li>
            <li>4+ first bloods: Movimentação +1 · clutch: Mentalidade +2 cada (máx. 3)</li>
            <li>Derrota com K/D ≥ 1: Mentalidade +1 · Deathmatch: só HS% ≥ 30 (+1)</li>
          </ul>
        </details>
      </form>

      <div className="grid content-start gap-4">
        <section className="holo">
          <div className="tag">[ Últimas {s.matches} partidas ]</div>
          <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-6">
            {stat("Vitórias", s.winRate == null ? null : `${s.winRate}%`)}
            {stat("K/D", num(s.kd))}
            {stat("ACS", num(s.avgAcs))}
            {stat("HS%", num(s.avgHs))}
            {stat("ADR", num(s.avgAdr))}
            {stat("Variação ACS", num(s.acsSpread))}
          </div>
          <p className="mt-2 text-[11px] text-muted">Variação do ACS: quanto menor, mais consistente. Precisa de 3 partidas com ACS. Deathmatch não entra.</p>
        </section>
        <section className="holo">
          <div className="tag">Histórico de partidas</div>
          {d.recentMatches.length === 0 ? (
            <p className="mt-2 text-sm text-muted">Nenhuma partida lançada.</p>
          ) : (
            <ul className="mt-2 grid gap-1.5 text-[13px]">
              {d.recentMatches.map((m) => (
                <li key={m.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-2 border-b border-[var(--line)] pb-1.5">
                  <span className="chip" style={{ color: m.result === "win" ? "var(--color-ok)" : m.result === "loss" ? "var(--color-holo)" : "var(--color-muted)" }}>
                    {m.result === "win" ? "V" : m.result === "loss" ? "D" : "E"}
                  </span>
                  <span className="truncate">{m.agent} · {m.map} <span className="text-muted">· {MODE_LABEL[m.mode]}</span></span>
                  <span className="display">{m.kills}/{m.deaths}/{m.assists} <span className="text-muted">K/D {num(kd(m))}</span></span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
