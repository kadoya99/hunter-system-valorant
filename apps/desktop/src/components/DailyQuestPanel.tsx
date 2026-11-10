import { useEffect, useState } from "react";
import { ACTIVITIES, activeSpec, CHAIN_GROUPS, dailyXp, itemDone, type ActivityUnit, type DailyItem, type DailyQuest } from "@hunter/core";
import { ATTRIBUTE_LABEL } from "./labels.ts";

const UNIT: Record<ActivityUnit, string> = { minutes: " min", bots: " bots", games: " partida(s)", check: "" };

function fmt(_unit: ActivityUnit, v: number): string {
  return String(v);
}

function useCountdown(deadlineIso: string): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const ms = Date.parse(deadlineIso) - now;
  if (ms <= 0) return "prazo encerrado";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return `faltam ${h}h${String(m).padStart(2, "0")}`;
}

interface Props {
  daily: DailyQuest;
  busy: boolean;
  onLog: (dailyId: string, itemId: string, delta: number) => void;
  onToggleAlt: (dailyId: string, itemId: string) => void;
  onExcuse?: (dailyId: string, reason: string) => void;
}

/** Painel da Daily Quest (ou da Penalty Quest, em vermelho). */
export function DailyQuestPanel({ daily, busy, onLog, onToggleAlt, onExcuse }: Props) {
  const penalty = daily.kind === "penalty";
  const accent = penalty ? "var(--color-danger)" : "var(--color-holo2)";
  const countdown = useCountdown(daily.deadlineAt);
  const deadline = new Date(daily.deadlineAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const done = daily.items.filter(itemDone).length;
  const open = daily.status === "active";
  const [excusing, setExcusing] = useState(false);
  const [reason, setReason] = useState("");

  return (
    <section
      className={`holo enter ${penalty ? "hazard" : "holo-focus"}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="tag" style={{ color: accent }}>
          [ {penalty ? "PENALTY QUEST" : "DAILY QUEST"} ]
        </div>
        {open && (
          <span className="text-xs" style={{ color: penalty ? "var(--color-danger)" : "var(--color-muted)" }}>
            prazo {deadline} · {countdown}
          </span>
        )}
      </div>
      <h2 className="display mt-1 text-xl font-bold tracking-wide">{daily.title}</h2>

      {daily.status === "completed" && (
        <p className="display mt-2 text-lg font-bold tracking-widest text-ok">{penalty ? "PENALIDADE ENCERRADA" : "QUEST CONCLUÍDA"}</p>
      )}
      {daily.status === "failed" && <p className="display mt-2 text-lg font-bold tracking-widest text-danger">QUEST FALHADA</p>}
      {daily.status === "excused" && <p className="mt-2 text-sm text-muted">Dia de recuperação: {daily.excuseReason}</p>}

      {daily.sequential && open && (
        <p className="mt-1 text-xs text-muted">Em ordem: cada treino só libera depois do anterior.</p>
      )}
      <ul className="mt-3 grid gap-2">
        {daily.items.map((item, idx) => {
          const locked = daily.sequential && daily.items.slice(0, idx).some((i) => !itemDone(i));
          const header = item.group > 0 && item.group !== daily.items[idx - 1]?.group ? CHAIN_GROUPS[item.group] : null;
          return (
            <li key={item.id} className="grid gap-2">
              {header && <div className="tag mt-1 text-ink">{header}</div>}
              <ItemRow item={item} open={open} busy={busy} penalty={penalty} locked={locked}
                onLog={(delta) => onLog(daily.id, item.id, delta)} onToggleAlt={() => onToggleAlt(daily.id, item.id)} />
            </li>
          );
        })}
      </ul>

      {open && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span style={{ color: daily.penalizable ? "var(--color-danger)" : "var(--color-muted)" }}>
            {penalty
              ? "⚠ Enquanto não concluir, a penalidade continua ativa."
              : daily.penalizable
                ? "⚠ Se não concluir até o prazo: PENALTY ZONE"
                : "Dia de teste: sem penalidade"}
          </span>
          <span className="text-muted">
            {done}/{daily.items.length} · Recompensa: {penalty ? "+30 XP e o fim da penalidade" : `+${dailyXp(daily)} XP · AP · treino`}
          </span>
        </div>
      )}

      {open && onExcuse && !penalty && (
        <div className="mt-3 border-t border-[var(--line)] pt-2">
          {!excusing ? (
            <button className="text-xs text-muted hover:text-holo2" onClick={() => setExcusing(true)}>
              Não consigo jogar hoje (doente, sem PC, viagem)
            </button>
          ) : (
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                onExcuse(daily.id, reason);
              }}
            >
              <input className="field max-w-xs text-xs" placeholder="O que aconteceu? (ex.: sem internet)" value={reason}
                onChange={(e) => setReason(e.target.value)} autoFocus maxLength={200} />
              <button className="btn btn-ghost text-xs" disabled={busy || !reason.trim()}>Registrar dia de recuperação</button>
              <button type="button" className="text-xs text-muted" onClick={() => setExcusing(false)}>cancelar</button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}

function ItemRow({ item, open, busy, penalty, locked, onLog, onToggleAlt }: {
  item: DailyItem; open: boolean; busy: boolean; penalty: boolean; locked: boolean;
  onLog: (delta: number) => void; onToggleAlt: () => void;
}) {
  const s = activeSpec(item);
  const ok = itemDone(item);
  const pct = Math.min(100, Math.round((item.progress / s.target) * 100));
  const steps = ACTIVITIES[s.code]?.quickSteps ?? [1];
  const remaining = Math.max(0, Math.round((s.target - item.progress) * 10) / 10);
  const altLabel = item.alt ? "trocar" : null;
  const isCheck = s.unit === "check";

  return (
    <div className="border px-3 py-2.5" style={{ borderColor: ok ? "rgba(23,229,183,.45)" : "rgba(236,232,225,.1)", background: "rgba(15,25,35,.6)", opacity: locked ? 0.45 : 1 }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className={`text-sm ${ok ? "text-ok" : ""}`}>{ok ? "✓ " : locked ? "🔒 " : ""}{s.label}</div>
          <div className="text-[11px] text-muted">
            {ATTRIBUTE_LABEL[s.attribute]}{s.tp ? ` · +${s.tp} TP` : ""}
            {open && item.alt && item.progress === 0 && (
              <button className="ml-2 text-holo2 hover:underline" disabled={busy} onClick={onToggleAlt}>
                ↺ {item.usingAlt ? "voltar ao original" : altLabel}
              </button>
            )}
          </div>
        </div>
        <span className="display text-lg font-bold" style={{ color: ok ? "var(--color-ok)" : penalty ? "var(--color-danger)" : "var(--color-holo2)" }}>
          {isCheck ? (ok ? "FEITO" : "PENDENTE") : `[ ${fmt(s.unit, item.progress)} / ${fmt(s.unit, s.target)}${UNIT[s.unit]} ]`}
        </span>
      </div>
      {!isCheck && (
        <div className="bar mt-2">
          <i style={{ width: `${pct}%`, ...(ok ? { background: "var(--color-ok)", boxShadow: "0 0 10px var(--color-ok)" } : {}) }} />
        </div>
      )}
      {open && !locked && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {!ok && !isCheck && steps.map((st) => (
            <button key={st} className="btn px-2.5 py-1 text-xs" disabled={busy} onClick={() => onLog(st)}>+{fmt(s.unit, st)}</button>
          ))}
          {!ok && (
            <button className="btn btn-primary px-2.5 py-1 text-xs" disabled={busy} onClick={() => onLog(remaining || 1)}>
              {isCheck ? "Feito" : "Completar"}
            </button>
          )}
          {item.progress > 0 && (
            <button className="btn btn-ghost px-2 py-1 text-xs" title="Desfazer" disabled={busy}
              onClick={() => onLog(-(isCheck ? 1 : Math.min(item.progress, steps[0]!)))}>
              −{isCheck ? "" : fmt(s.unit, Math.min(item.progress, steps[0]!))}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
