import { useEffect, useState } from "react";
import type { SystemNotification } from "@hunter/core";

const COLOR: Record<SystemNotification["kind"], string> = {
  info: "var(--color-holo2)",
  level_up: "var(--color-gold)",
  rank_up: "var(--color-gold)",
  reward: "var(--color-gold)",
  warning: "var(--color-danger)",
};

export function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="text-right">
      <div className="display text-2xl font-bold">{now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</div>
      <div className="text-xs text-muted">{now.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" })}</div>
    </div>
  );
}

export function SystemFeed({ items }: { items: SystemNotification[] }) {
  return (
    <section className="holo">
      <div className="tag">[ System ]</div>
      {items.length === 0 && <p className="mt-2 text-sm text-muted">Sem mensagens.</p>}
      <ul className="mt-1">
        {items.map((n) => (
          <li
            key={n.id}
            className="mt-2 px-2.5 py-2 text-[13px]"
            style={{ borderLeft: `2px solid ${COLOR[n.kind]}`, background: "rgba(236,232,225,.03)" }}
          >
            <div className="display font-semibold tracking-wide">{n.title}</div>
            <div className="text-muted">{n.body}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
