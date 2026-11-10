import { DEFAULT_REWARDS, type Quest } from "@hunter/core";
import { ATTRIBUTE_LABEL, DIFFICULTY_LABEL, formatDue } from "./labels.ts";

interface Props {
  weekly: Quest[];
  special: Quest | null;
  busy: boolean;
  onStep: (questId: string, stepId: string) => void;
  onComplete: (questId: string) => void;
}

/** Semanais e desafio especial gerados pelo System para os atributos mais baixos. */
export function SystemQuests({ weekly, special, busy, onStep, onComplete }: Props) {
  return (
    <>
      <section className="holo">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="tag">[ Missões semanais ]</div>
          {weekly[0]?.dueAt && <span className="text-xs text-muted">vencem {formatDue(weekly[0].dueAt)}</span>}
        </div>
        <p className="mt-1 text-xs text-muted">Escolhidas pelos seus atributos mais baixos. Vencer sem fazer não gera penalidade.</p>
        {weekly.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Nenhuma missão nesta semana ainda.</p>
        ) : (
          <ul className="mt-3 grid gap-2.5">
            {weekly.map((q) => <QuestCard key={q.id} q={q} busy={busy} onStep={onStep} onComplete={onComplete} />)}
          </ul>
        )}
      </section>
      {special && (
        <section className="holo holo-focus">
          <div className="tag" style={{ color: "var(--color-gold)" }}>[ Desafio especial ]</div>
          <ul className="mt-3">
            <QuestCard q={special} busy={busy} onStep={onStep} onComplete={onComplete} />
          </ul>
        </section>
      )}
    </>
  );
}

function QuestCard({ q, busy, onStep, onComplete }: { q: Quest; busy: boolean; onStep: Props["onStep"]; onComplete: Props["onComplete"] }) {
  const open = q.status === "available" || q.status === "in_progress";
  const done = q.steps.filter((s) => s.doneAt).length;
  const pct = q.steps.length ? Math.round((done / q.steps.length) * 100) : 0;
  const tp = DEFAULT_REWARDS.trainingPoints[q.difficulty];
  return (
    <li className="border px-3 py-2.5" style={{ borderColor: q.status === "completed" ? "rgba(23,229,183,.45)" : "rgba(236,232,225,.1)", background: "rgba(15,25,35,.6)" }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className={`display text-base font-bold ${q.status === "completed" ? "text-ok" : ""}`}>
          {q.status === "completed" ? "✓ " : ""}{q.title}
        </div>
        <span className="text-[11px] text-muted">
          {q.status === "expired" ? "venceu" : `${DIFFICULTY_LABEL[q.difficulty]} · +${DEFAULT_REWARDS.baseXp[q.difficulty]} XP`}
        </span>
      </div>
      <p className="mt-0.5 text-xs text-muted">{q.description}</p>
      <div className="mt-1 text-[11px]">
        <span className="text-holo2">{ATTRIBUTE_LABEL[q.attribute]} +{tp} TP</span>
        {q.secondaryAttribute && <span className="text-muted"> · {ATTRIBUTE_LABEL[q.secondaryAttribute]} +{Math.max(1, Math.floor(tp / 2))} TP</span>}
      </div>
      {q.steps.length > 0 && (
        <>
          <div className="bar mt-2"><i style={{ width: `${pct}%` }} /></div>
          <ul className="mt-2 grid gap-1">
            {q.steps.map((s) => (
              <li key={s.id}>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={!!s.doneAt} disabled={busy || !open || !!s.doneAt} onChange={() => onStep(q.id, s.id)} />
                  <span className={s.doneAt ? "text-muted line-through" : ""}>{s.title}</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      {open && (
        <button className={`btn mt-2 px-3 py-1 text-xs ${done === q.steps.length ? "btn-primary" : ""}`} disabled={busy} onClick={() => onComplete(q.id)}>
          Concluir missão
        </button>
      )}
    </li>
  );
}
