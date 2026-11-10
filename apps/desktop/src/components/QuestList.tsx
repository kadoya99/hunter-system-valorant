import type { Quest } from "@hunter/core";
import { formatDue, KIND_COLOR, KIND_LABEL } from "./labels.ts";

interface Props {
  quests: Quest[];
  nextId: string | null;
  completedToday: number;
  busy: boolean;
  onComplete: (id: string) => void;
}

export function QuestList({ quests, nextId, completedToday, busy, onComplete }: Props) {
  const total = completedToday + quests.length;
  const pct = total ? Math.round((completedToday / total) * 100) : 0;
  return (
    <section className="holo">
      <div className="flex items-baseline justify-between">
        <div className="tag">Missões abertas</div>
        <span className="text-xs text-muted">{completedToday} concluída{completedToday === 1 ? "" : "s"} hoje</span>
      </div>
      <div className="bar mt-2">
        <i style={{ width: `${pct}%`, background: "var(--color-ok)", boxShadow: "0 0 10px var(--color-ok)" }} />
      </div>
      {quests.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Nada aberto.</p>
      ) : (
        <ul className="mt-3 grid gap-2">
          {quests.map((q) => (
            <li
              key={q.id}
              className="grid grid-cols-[auto_1fr_auto] items-center gap-2.5 rounded border px-2.5 py-2"
              style={{ borderColor: q.id === nextId ? "var(--color-holo)" : "rgba(255,70,85,.14)", background: "rgba(15,25,35,.5)" }}
            >
              <span
                className="display rounded-sm border px-1.5 py-px text-[11px] font-bold tracking-wider"
                style={{ color: KIND_COLOR[q.kind], borderColor: KIND_COLOR[q.kind] }}
              >
                {KIND_LABEL[q.kind]}
              </span>
              <span className="min-w-0 truncate">
                {q.title}
                {q.status === "in_progress" && <span className="ml-2 text-xs text-holo2">em andamento</span>}
              </span>
              <span className="flex items-center gap-2">
                {q.dueAt && <span className="text-xs text-danger">{formatDue(q.dueAt)}</span>}
                <button
                  className="grid h-6 w-6 place-items-center rounded-sm border border-[var(--line)] text-ok hover:border-ok disabled:opacity-40"
                  title="Concluir"
                  aria-label={`Concluir ${q.title}`}
                  disabled={busy}
                  onClick={() => onComplete(q.id)}
                >
                  ✓
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
