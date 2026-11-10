import { DEFAULT_REWARDS, type Dashboard } from "@hunter/core";
import { ATTRIBUTE_LABEL, DIFFICULTY_LABEL, formatDue, KIND_LABEL } from "./labels.ts";

interface Props {
  d: Dashboard;
  busy: boolean;
  onStart: (questId: string) => void;
  onStep: (questId: string, stepId: string) => void;
  onComplete: (questId: string) => void;
}

export function NextMission({ d, busy, onStart, onStep, onComplete }: Props) {
  const q = d.nextQuest;
  if (!q) {
    return (
      <section className="holo holo-focus">
        <div className="tag">[ Próxima missão ]</div>
        <h2 className="display mt-2 text-2xl font-bold">Nenhuma missão aberta</h2>
        <p className="mt-1 text-muted">Registre a próxima coisa que você precisa fazer no campo abaixo. Uma frase basta.</p>
      </section>
    );
  }
  const step = d.nextAction;
  const doneSteps = q.steps.filter((s) => s.doneAt).length;
  const baseXp = DEFAULT_REWARDS.baseXp[q.difficulty];

  return (
    <section className="holo holo-focus enter" key={q.id}>
      <div className="tag">[ Próxima missão ]</div>
      <h2 className="display mt-1.5 text-[28px] font-bold leading-tight">{step ? step.title : q.title}</h2>
      <div className="text-sm text-muted">
        {step ? <>Etapa {doneSteps + 1} de {q.steps.length} · {q.title}</> : <>{KIND_LABEL[q.kind]} · {DIFFICULTY_LABEL[q.difficulty]}</>}
        {q.estMinutes ? ` · ~${q.estMinutes} min` : ""}
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-[13px]">
        <span className="text-holo2">até +{baseXp} XP</span>
        <span className="text-gold">até +{Math.round(baseXp * DEFAULT_REWARDS.apRatio)} AP</span>
        <span>{ATTRIBUTE_LABEL[q.attribute]}</span>
        {q.dueAt && <span className="text-danger">● prazo {formatDue(q.dueAt)}</span>}
      </div>
      <div className="mt-5 flex flex-wrap gap-2.5">
        {q.status === "available" && (
          <button className="btn btn-primary" disabled={busy} onClick={() => onStart(q.id)}>
            ▶ Começar
          </button>
        )}
        {step && (
          <button className={`btn ${q.status === "in_progress" ? "btn-primary" : ""}`} disabled={busy} onClick={() => onStep(q.id, step.id)}>
            Concluir etapa
          </button>
        )}
        <button className={`btn ${!step && q.status === "in_progress" ? "btn-primary" : ""}`} disabled={busy} onClick={() => onComplete(q.id)}>
          Concluir quest
        </button>
      </div>
    </section>
  );
}
