import { useState, type FormEvent } from "react";
import { ATTRIBUTE_INFO, ATTRIBUTES, DEFAULT_BASELINE, rankStatus, type AttributeMap, type HunterSystem, type Player } from "@hunter/core";
import { errorMessage } from "../components/errors.ts";

interface Props {
  system: HunterSystem;
  onDone: (p: Player) => void;
}

const STEPS = 3;

/**
 * Despertar: nome, atributos iniciais (já preenchidos com a linha de base
 * combinada), elo e Radiant, horário de acordar.
 */
export function Awakening({ system, onDone }: Props) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [stats, setStats] = useState<Record<string, string>>(() =>
    Object.fromEntries(ATTRIBUTES.map((a) => [a, String(DEFAULT_BASELINE[a])])),
  );
  const [elo, setElo] = useState("Imortal 1");
  const [radiant, setRadiant] = useState(false);
  const [wake, setWake] = useState("09:00");
  const [error, setError] = useState<string | null>(null);
  const [player, setPlayer] = useState<Player | null>(null);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const parsed = Object.fromEntries(ATTRIBUTES.map((a) => [a, Number(stats[a])])) as AttributeMap;
  const valid = ATTRIBUTES.every((a) => Number.isInteger(parsed[a]) && parsed[a] >= 0 && parsed[a] <= 100);
  const preview = valid ? rankStatus(parsed, radiant) : null;

  async function finish(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      setPlayer(await system.awaken({ name, timeZone, wakeTime: wake, baseline: parsed, valorantElo: elo, radiant }));
      setStep(4);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="mx-auto flex min-h-full max-w-2xl items-center px-4 py-10">
      <div key={step} className="holo holo-focus enter w-full px-6 py-8 text-center sm:px-8">
        {step === 0 && (
          <>
            <div className="tag">[ System ]</div>
            <h1 className="display mt-3 text-3xl font-bold tracking-[0.2em]">VOCÊ FOI ESCOLHIDO</h1>
            <p className="mt-4 text-muted">
              Seu treino vira missão, suas partidas viram evidência e cada ponto de atributo tem um motivo registrado.
            </p>
            <button className="btn btn-primary mt-6" onClick={() => setStep(1)} autoFocus>Aceitar</button>
          </>
        )}

        {step === 1 && (
          <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) setStep(2); }}>
            <div className="tag">[ Protocolo de Despertar · 1 de {STEPS} ]</div>
            <h1 className="display mt-3 text-2xl font-bold tracking-[0.16em]">IDENTIFICAÇÃO</h1>
            <p className="mt-2 text-muted">Como o System deve chamar você? Pode ser o seu nick.</p>
            <input className="field mt-5 text-center text-lg" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
            <button className="btn btn-primary mt-5" disabled={!name.trim()}>Continuar</button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={(e) => { e.preventDefault(); if (valid) setStep(3); }}>
            <div className="tag">[ Protocolo de Despertar · 2 de {STEPS} ]</div>
            <h1 className="display mt-3 text-2xl font-bold tracking-[0.16em]">ATRIBUTOS INICIAIS</h1>
            <p className="mt-2 text-sm text-muted">Já preenchidos com a sua linha de base. De 0 a 100. Depois do Despertar eles só mudam por treino ou partida.</p>
            <div className="mt-5 grid grid-cols-2 gap-2.5 text-left sm:grid-cols-5">
              {ATTRIBUTES.map((a) => (
                <label key={a} className="grid gap-1 text-[11px] text-muted">
                  {ATTRIBUTE_INFO[a].name}
                  <input className="field text-center" inputMode="numeric" value={stats[a]} onChange={(e) => setStats((s) => ({ ...s, [a]: e.target.value }))} />
                </label>
              ))}
            </div>
            {!valid && <p className="mt-3 text-sm text-danger">Use números inteiros de 0 a 100.</p>}
            <div className="mt-5 flex justify-center gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => setStep(1)}>Voltar</button>
              <button className="btn btn-primary" disabled={!valid}>Continuar</button>
            </div>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={finish}>
            <div className="tag">[ Protocolo de Despertar · 3 de {STEPS} ]</div>
            <h1 className="display mt-3 text-2xl font-bold tracking-[0.16em]">VALORANT E ROTINA</h1>
            <div className="mx-auto mt-5 grid max-w-sm gap-3 text-left">
              <label className="grid gap-1 text-xs text-muted">Elo atual no Valorant (só para exibir)
                <input className="field" value={elo} maxLength={40} onChange={(e) => setElo(e.target.value)} />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={radiant} onChange={(e) => setRadiant(e.target.checked)} /> Já sou Radiant
              </label>
              <label className="grid gap-1 text-xs text-muted">Que horas você costuma acordar? O dia do System começa nesse horário.
                <input type="time" className="field" value={wake} onChange={(e) => setWake(e.target.value)} required />
              </label>
              <p className="text-xs text-muted">Fuso detectado: {timeZone}</p>
            </div>
            {preview && (
              <p className="mt-4 text-sm">
                Média {preview.average.toLocaleString("pt-BR")} · rank calculado <b>{preview.calculated}</b>
                {preview.penaltyApplied ? <> · −1 por não ser Radiant · rank atual <b className="text-holo">{preview.final}</b></> : <> · rank atual <b className="text-holo">{preview.final}</b></>}
              </p>
            )}
            {error && <p className="mt-3 text-sm text-danger">{error}</p>}
            <div className="mt-5 flex justify-center gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => setStep(2)}>Voltar</button>
              <button className="btn btn-primary">Despertar</button>
            </div>
          </form>
        )}

        {step === 4 && player && preview && (
          <>
            <div className="tag">[ Mensagem do System ]</div>
            <div className="display sweep mt-4 space-y-1 text-xl font-semibold">
              <p>Despertar concluído.</p>
              <p>Agente identificado: {player.name}.</p>
              <p>Rank calculado: {preview.calculated}{preview.penaltyApplied ? " · penalidade Radiant: −1" : ""}.</p>
              <p className="text-holo">Rank atual: {player.rank}.</p>
              <p>Level: 1.</p>
            </div>
            <button className="btn btn-primary mt-6" onClick={() => onDone(player)} autoFocus>Entrar</button>
          </>
        )}

        {step > 0 && step < 4 && (
          <div className="mt-6 flex justify-center gap-1.5" aria-hidden>
            {Array.from({ length: STEPS }, (_, i) => (
              <i key={i} className={`h-[3px] w-6 ${i < step ? "bg-holo" : "bg-[var(--line)]"}`} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
