import { useState, type FormEvent } from "react";

interface Props {
  busy: boolean;
  onSubmit: (baseline: Record<string, number | null>, sleepTime: string) => void;
}

/** Ativação da Daily Quest: só precisa do horário de dormir (prazo). As metas da cadeia são fixas. */
export function TrainingSetup({ busy, onSubmit }: Props) {
  const [sleep, setSleep] = useState("23:00");

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit({}, sleep);
  }

  return (
    <form className="holo holo-focus enter" onSubmit={submit}>
      <div className="tag">[ System · Daily Quest ]</div>
      <h2 className="display mt-2 text-2xl font-bold tracking-wide">AQUECIMENTO OBRIGATÓRIO</h2>
      <ol className="mt-2 grid gap-1 text-sm">
        <li><b className="text-holo">1.</b> Drones no Range: 10 min</li>
        <li><b className="text-holo">2.</b> Bots no Range: Vandal 5 min, Guardian 3 min, Sheriff 2 min</li>
        <li><b className="text-holo">3.</b> 60 bots no difícil de Sheriff</li>
      </ol>
      <p className="mt-2 text-xs text-muted">Em ordem: cada treino só libera depois do anterior.</p>
      <label className="mt-4 grid max-w-xs gap-1 text-xs text-muted">
        Que horas você dorme? (prazo da Daily Quest)
        <input className="field" type="time" value={sleep} onChange={(e) => setSleep(e.target.value)} required />
      </label>
      <p className="mt-4 text-xs text-muted">
        Se o aquecimento não for concluído até a hora de dormir, você perde o AP que ele daria e 1 TP em cada atributo do que faltou. Hoje é dia de teste: nada é descontado.
      </p>
      <button className="btn btn-primary mt-4" disabled={busy}>Aceitar o treinamento</button>
    </form>
  );
}
