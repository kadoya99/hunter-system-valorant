import type { DayMark, StreakView, Streaks } from "@hunter/core";

const COLOR = { daily: "var(--color-warmup)", kovaaks: "var(--color-kovaaks)" } as const;
const NAME = { daily: "Aquecimento", kovaaks: "Kovaaks" } as const;
const TITLE: Record<DayMark, string> = {
  done: "concluído", failed: "não concluído", excused: "dia de recuperação", today: "hoje", none: "sem missão",
};

/** Sequência de dias como no Hunter System original, uma para cada treino obrigatório. */
export function StreakPanel({ s }: { s: Streaks }) {
  return (
    <section className="holo">
      <div className="tag">[ Sequência de treinos ]</div>
      <div className="mt-2 grid gap-4">
        <StreakRow v={s.warmup} />
        <StreakRow v={s.kovaaks} />
      </div>
    </section>
  );
}

function StreakRow({ v }: { v: StreakView }) {
  const color = v.broken ? "var(--color-fail)" : COLOR[v.kind];
  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: COLOR[v.kind] }}>{NAME[v.kind]}</div>
          <div className="display text-3xl font-bold" style={{ color }}>
            {v.streak} <span className="text-base font-semibold">{v.streak === 1 ? "dia" : "dias"}</span>
          </div>
          {v.broken && <div className="text-[11px]" style={{ color }}>sequência quebrada</div>}
        </div>
        <div className="text-right text-xs text-muted">
          <div>recorde <b className="text-ink">{v.best}</b></div>
          <div>total <b className="text-ink">{v.totalDone}</b></div>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-14 gap-1" style={{ gridTemplateColumns: "repeat(14, minmax(0, 1fr))" }} aria-label={`${NAME[v.kind]}: últimos 28 dias`}>
        {v.days.map((x) => {
          const fill = x.mark === "done" ? COLOR[v.kind] : x.mark === "failed" ? "var(--color-fail)" : x.mark === "excused" ? "rgba(139,151,143,.3)" : "transparent";
          const border = x.mark === "today" ? COLOR[v.kind] : x.mark === "none" ? "rgba(236,232,225,.12)" : fill;
          return (
            <div key={x.day} title={`${x.day.slice(8, 10)}/${x.day.slice(5, 7)} · ${TITLE[x.mark]}`}
              className="aspect-square rounded-sm border" style={{ background: fill, borderColor: border }} />
          );
        })}
      </div>
    </div>
  );
}
