import { useState } from "react";
import { ATTRIBUTE_INFO, ATTRIBUTES, RANK_THRESHOLDS, RANKS, type Dashboard } from "@hunter/core";
import { num } from "./labels.ts";

/** Painel de status: nome, level, XP e os 10 atributos com barra de 0 a 100. */
export function PlayerCard({ d }: { d: Dashboard }) {
  const { level, player, progression } = d;
  const pct = level.xpForNext ? Math.round((level.xpIntoLevel / level.xpForNext) * 100) : 100;
  const lowest = Math.min(...ATTRIBUTES.map((a) => progression.stats[a]));
  const [open, setOpen] = useState<string | null>(null);

  return (
    <section className="holo">
      <div className="flex items-center gap-3.5">
        <div className="rank-badge" aria-label={`Rank ${player.rank}`}>{player.rank}</div>
        <div className="min-w-0">
          <div className="tag">Agente</div>
          <div className="display truncate text-[22px] font-bold uppercase">{player.name}</div>
          {player.valorantElo && <div className="text-xs text-muted">Valorant: {player.valorantElo}</div>}
        </div>
      </div>

      <div className="mt-4 flex items-baseline justify-between">
        <span className="display text-lg font-bold">LEVEL {level.level}</span>
        <span className="text-xs text-muted">{level.xpForNext ? `${level.xpIntoLevel} / ${level.xpForNext} XP` : "Nível máximo"}</span>
      </div>
      <div className="bar mt-1.5" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${pct}%` }} />
      </div>

      <div className="tag mt-5">Atributos</div>
      <ul className="mt-2 grid gap-2.5">
        {ATTRIBUTES.map((a) => {
          const v = progression.stats[a];
          const tp = d.trainingProgress[a];
          const tpPct = tp.need ? Math.min(100, Math.round((tp.have / tp.need) * 100)) : 100;
          const weak = v === lowest;
          return (
            <li key={a}>
              <button className="w-full text-left" onClick={() => setOpen(open === a ? null : a)} aria-expanded={open === a}>
                <div className="flex items-baseline justify-between text-[13px]">
                  <span>
                    {ATTRIBUTE_INFO[a].name}
                    {weak && <span className="ml-1.5 text-[10px] text-danger">PRIORIDADE</span>}
                  </span>
                  <b className="display text-base">{v}</b>
                </div>
                <div className="bar mt-1" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={ATTRIBUTE_INFO[a].name}>
                  <i style={{ width: `${v}%` }} />
                </div>
                <div className="mt-0.5 h-[2px] bg-[var(--line)]" title="Treino acumulado até o próximo ponto">
                  <div className="h-full bg-ok" style={{ width: `${tpPct}%` }} />
                </div>
              </button>
              {open === a && (
                <div className="enter mt-1.5 text-[11px] text-muted">
                  <div>Treino: {tp.have}{tp.need ? ` / ${tp.need} TP para ${v + 1}` : " · no máximo"}</div>
                  <div>{ATTRIBUTE_INFO[a].covers.join(" · ")}</div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] text-muted">Barra verde: treino acumulado para o próximo +1. Toque num atributo para ver o que ele cobre.</p>

      <div className="mt-4 flex justify-between">
        <span className="text-muted">AP</span>
        <b className="display text-lg text-gold">{progression.apBalance}</b>
      </div>
      <div className="flex justify-between">
        <span className="text-muted">Penalidades ativas</span>
        {d.training.penalty ? <b className="text-danger">1 · nível {d.training.penalty.level}</b> : <b className="text-ok">0</b>}
      </div>
    </section>
  );
}

/** Painel de classificação: média → rank calculado → penalidade Radiant → rank atual. */
export function RankPanel({ d, busy, onSetValorant }: { d: Dashboard; busy: boolean; onSetValorant: (radiant: boolean, elo: string) => void }) {
  const r = d.rank;
  const [elo, setElo] = useState(d.player.valorantElo);
  return (
    <section className="holo">
      <div className="tag">[ Classificação do System ]</div>
      <div className="mt-3 grid grid-cols-3 items-center gap-2 text-center">
        <div>
          <div className="text-[10px] uppercase tracking-widest text-muted">Calculado</div>
          <div className="display text-3xl font-bold">{r.calculated}</div>
        </div>
        <div className="text-[11px]" style={{ color: r.penaltyApplied ? "var(--color-danger)" : "var(--color-ok)" }}>
          {r.penaltyApplied ? "−1 sem Radiant" : r.radiant ? "Radiant ✓" : "sem penalidade"}
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-widest text-muted">Atual</div>
          <div className="display text-3xl font-bold text-holo">{r.final}</div>
        </div>
      </div>
      <p className="mt-2 text-center text-xs text-muted">
        Média dos 10 atributos: <b className="text-ink">{num(r.average)}</b>
        {r.next ? <> · faltam {num(r.next.missing)} para {r.next.rank} calculado</> : null}
      </p>
      {d.rankHold && (
        <p className="mt-2 text-center text-xs" style={{ color: "var(--color-danger)" }}>
          Rank {d.rankHold.target} segurado: {d.rankHold.gate.reason}. Veja a aba Partidas.
        </p>
      )}
      <div className="mt-3 flex gap-1" aria-label="Faixas de rank">
        {RANKS.map((k) => (
          <div key={k} className="flex-1 text-center text-[10px]" title={`${k}: média ${RANK_THRESHOLDS[k]}+`}>
            <div className="h-1" style={{ background: k === r.calculated ? "var(--color-holo)" : "var(--line)" }} />
            <span className={k === r.calculated ? "text-ink" : "text-muted"}>{k} {RANK_THRESHOLDS[k]}</span>
          </div>
        ))}
      </div>
      <form
        className="mt-4 grid gap-2 border-t border-[var(--line)] pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          onSetValorant(r.radiant, elo);
        }}
      >
        <label className="grid gap-1 text-xs text-muted">
          Elo no Valorant (só para exibir)
          <div className="flex gap-2">
            <input className="field" value={elo} maxLength={40} onChange={(e) => setElo(e.target.value)} placeholder="Ex.: Imortal 1" />
            <button className="btn btn-ghost" disabled={busy}>Salvar</button>
          </div>
        </label>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={r.radiant} disabled={busy} onChange={(e) => onSetValorant(e.target.checked, elo)} />
          Cheguei ao Radiant (remove o −1 do rank)
        </label>
      </form>
    </section>
  );
}
