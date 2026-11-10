import { useEffect } from "react";

export interface Flash {
  id: number;
  kind: "reward" | "level" | "rank" | "error";
  title: string;
  lines: string[];
}

/** Aviso central que some sozinho. Level up e rank up ficam mais tempo. */
export function RewardFlash({ flash, onDone }: { flash: Flash | null; onDone: () => void }) {
  useEffect(() => {
    if (!flash) return;
    const ms = flash.kind === "reward" ? 1800 : flash.kind === "error" ? 3500 : 3200;
    const t = setTimeout(onDone, ms);
    return () => clearTimeout(t);
  }, [flash, onDone]);

  if (!flash) return null;
  const color =
    flash.kind === "error" ? "var(--color-danger)" : flash.kind === "reward" ? "var(--color-holo2)" : "var(--color-gold)";
  const big = flash.kind === "level" || flash.kind === "rank";
  return (
    <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center p-4" role="status" aria-live="polite">
      <div
        key={flash.id}
        className="holo sweep px-8 py-6 text-center"
        style={{ background: "rgba(15,25,35,.96)", borderColor: color, boxShadow: `0 0 0 1px ${color}, 0 0 40px ${color}55`, animation: `flash ${big ? 3.2 : 1.8}s ease both` }}
      >
        <div className="tag" style={{ color }}>[ Notificação do System ]</div>
        <div className={`display mt-2 font-bold tracking-[0.18em] ${big ? "text-4xl" : "text-2xl"}`} style={{ color }}>
          {flash.title}
        </div>
        {flash.lines.map((l) => (
          <div key={l} className="display mt-1 text-lg">{l}</div>
        ))}
      </div>
    </div>
  );
}
