import type { Dashboard, HistoryEntry } from "@hunter/core";
import { ATTRIBUTE_LABEL, num } from "./labels.ts";

const SOURCE: Record<HistoryEntry["source"], string> = {
  baseline: "Linha de base",
  training: "Evolução",
  quest: "Missão",
  match: "Partida",
  achievement: "Conquista",
  reward: "Loja",
  system: "System",
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Histórico de evolução, ranks e conquistas. Cada linha mostra de onde veio. */
export function HistoryPanel({ d }: { d: Dashboard }) {
  const unlocked = d.achievements.filter((a) => a.unlockedAt).length;
  return (
    <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
      <section className="holo">
        <div className="tag">[ Histórico de evolução ]</div>
        <p className="mt-1 text-xs text-muted">Treino (TP) acumula; quando paga o custo, o atributo sobe +1. Nada sobe sem motivo registrado.</p>
        <ul className="mt-3 grid gap-1.5">
          {d.history.map((h) => {
            const up = h.type === "attr_granted";
            const lost = h.type === "train_spent";
            return (
              <li key={h.id} className="grid grid-cols-[auto_1fr] gap-x-3 border-b border-[var(--line)] pb-1.5 text-[13px]">
                <span className="display w-28 font-bold" style={{ color: lost ? "var(--color-fail)" : up ? "var(--color-holo)" : "var(--color-ok)" }}>
                  {h.attribute ? ATTRIBUTE_LABEL[h.attribute] : ""}
                  <br />
                  {up ? (h.source === "baseline" ? `= ${h.amount}` : `+${h.amount}`) : lost ? `−${h.amount} TP` : `+${h.amount} TP`}
                </span>
                <span>
                  <span className="text-muted">{SOURCE[h.source]} · {when(h.at)}</span>
                  <br />
                  {h.reason ?? "—"}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid content-start gap-4">
        <section className="holo">
          <div className="tag">[ Mudanças de rank ]</div>
          <ul className="mt-2 grid gap-1.5 text-[13px]">
            {d.rankChanges.map((c) => (
              <li key={c.id} className="border-b border-[var(--line)] pb-1.5">
                <b className="display text-base">{c.fromRank} → {c.toRank}</b>
                <span className="text-muted"> · média {num(c.average)} · calculado {c.calculated}{c.radiant ? " · Radiant" : ""} · {when(c.at)}</span>
                <div>{c.reason}</div>
              </li>
            ))}
          </ul>
        </section>
        <section className="holo">
          <div className="tag">[ Conquistas · {unlocked}/{d.achievements.length} ]</div>
          <ul className="mt-2 grid gap-1.5 text-[13px]">
            {d.achievements.map((a) => (
              <li key={a.code} className="flex items-baseline justify-between gap-2" style={{ opacity: a.unlockedAt ? 1 : 0.45 }}>
                <span>
                  <b className={a.unlockedAt ? "text-gold" : ""}>{a.unlockedAt ? "★ " : "☆ "}{a.title}</b>
                  <span className="text-muted"> · {a.description}</span>
                </span>
                <span className="whitespace-nowrap text-[11px] text-muted">{a.xp ? `+${a.xp} XP ` : ""}+{a.ap} AP</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
