import { useEffect, useState } from "react";
import { ACTIVITIES, activeSpec, CHAIN_GROUPS, dailyAp, dailyXp, failedAttributes, isUnlocked, itemDone, type ActivityUnit, type DailyItem, type DailyQuest } from "@hunter/core";
import { ATTRIBUTE_LABEL } from "./labels.ts";

const UNIT: Record<ActivityUnit, string> = { minutes: " min", bots: " bots", games: " partida(s)", check: "" };

function fmt(_unit: ActivityUnit, v: number): string {
  return String(v);
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function left(ms: number): string {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return `${h}h${String(m).padStart(2, "0")}`;
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Cor de cada missão: aquecimento verde, Kovaaks amarelo, não concluída vermelho. */
export function questColor(d: Pick<DailyQuest, "kind" | "status">): string {
  if (d.status === "failed" || d.kind === "penalty") return "var(--color-fail)";
  return d.kind === "kovaaks" ? "var(--color-kovaaks)" : "var(--color-warmup)";
}

interface Props {
  daily: DailyQuest;
  busy: boolean;
  onLog: (dailyId: string, itemId: string, delta: number) => void;
  onToggleAlt: (dailyId: string, itemId: string) => void;
  onExcuse?: (dailyId: string, reason: string) => void;
}

/** Painel do aquecimento (verde) ou do Kovaaks (amarelo). Vermelho quando falha. */
export function DailyQuestPanel({ daily, busy, onLog, onToggleAlt, onExcuse }: Props) {
  const kovaaks = daily.kind === "kovaaks";
  const accent = questColor(daily);
  const now = useNow();
  const unlocked = isUnlocked(daily, new Date(now));
  const msLeft = Date.parse(daily.deadlineAt) - now;
  const done = daily.items.filter(itemDone).length;
  const open = daily.status === "active";
  const [excusing, setExcusing] = useState(false);
  const [reason, setReason] = useState("");
  const atRisk = failedAttributes(daily).map((a) => ATTRIBUTE_LABEL[a]);

  return (
    <section className="holo enter" style={{ borderColor: accent, boxShadow: `inset 3px 0 0 ${accent}` }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="tag" style={{ color: accent }}>
          [ {kovaaks ? "KOVAAKS · OBRIGATÓRIO" : "AQUECIMENTO · OBRIGATÓRIO"} ]
        </div>
        {open && (
          <span className="text-xs text-muted">
            {unlocked
              ? `prazo ${hhmm(daily.deadlineAt)} · ${msLeft > 0 ? `faltam ${left(msLeft)}` : "prazo encerrado"}`
              : `libera às ${hhmm(daily.unlockAt!)} · em ${left(Date.parse(daily.unlockAt!) - now)}`}
          </span>
        )}
      </div>
      <h2 className="display mt-1 text-xl font-bold tracking-wide">{daily.title}</h2>

      {daily.status === "completed" && (
        <p className="display mt-2 text-lg font-bold tracking-widest" style={{ color: accent }}>CONCLUÍDO</p>
      )}
      {daily.status === "failed" && <p className="display mt-2 text-lg font-bold tracking-widest" style={{ color: accent }}>NÃO CONCLUÍDO</p>}
      {daily.status === "excused" && <p className="mt-2 text-sm text-muted">Dia de recuperação: {daily.excuseReason}</p>}

      {daily.sequential && open && (
        <p className="mt-1 text-xs text-muted">Em ordem: cada treino só libera depois do anterior.</p>
      )}
      {kovaaks && open && !unlocked && (
        <p className="mt-1 text-xs" style={{ color: accent }}>🔒 Só libera a partir das 19:00. O treino muda a cada dia: Tracking, Flick Tracking, Flick and Spray, Spray.</p>
      )}
      <ul className="mt-3 grid gap-2">
        {daily.items.map((item, idx) => {
          const locked = !unlocked || (daily.sequential && daily.items.slice(0, idx).some((i) => !itemDone(i)));
          const header = item.group > 0 && item.group !== daily.items[idx - 1]?.group ? CHAIN_GROUPS[item.group] : null;
          return (
            <li key={item.id} className="grid gap-2">
              {header && <div className="tag mt-1 text-ink">{header}</div>}
              <ItemRow item={item} open={open} busy={busy} accent={accent} locked={locked}
                onLog={(delta) => onLog(daily.id, item.id, delta)} onToggleAlt={() => onToggleAlt(daily.id, item.id)} />
            </li>
          );
        })}
      </ul>

      {open && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span style={{ color: daily.penalizable ? "var(--color-fail)" : "var(--color-muted)" }}>
            {daily.penalizable
              ? `⚠ Se não concluir até ${hhmm(daily.deadlineAt)}: −${dailyAp(daily)} AP e −1 TP em ${atRisk.join(", ")}`
              : kovaaks ? "Primeiro dia do Kovaaks: não desconta nada" : "Dia de teste: não desconta nada"}
          </span>
          <span className="text-muted">
            {done}/{daily.items.length} · Recompensa: +{dailyXp(daily)} XP · +{dailyAp(daily)} AP · treino
          </span>
        </div>
      )}

      {open && onExcuse && (
        <div className="mt-3 border-t border-[var(--line)] pt-2">
          {!excusing ? (
            <button className="text-xs text-muted hover:text-holo2" onClick={() => setExcusing(true)}>
              {kovaaks ? "Não consigo fazer o Kovaaks hoje" : "Não consigo jogar hoje (doente, sem PC, viagem)"}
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

function ItemRow({ item, open, busy, accent, locked, onLog, onToggleAlt }: {
  item: DailyItem; open: boolean; busy: boolean; accent: string; locked: boolean;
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
    <div className="border px-3 py-2.5" style={{ borderColor: ok ? accent : "rgba(236,232,225,.1)", background: "rgba(15,25,35,.6)", opacity: locked ? 0.45 : 1 }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm" style={ok ? { color: accent } : undefined}>{ok ? "✓ " : locked ? "🔒 " : ""}{s.label}</div>
          <div className="text-[11px] text-muted">
            {ATTRIBUTE_LABEL[s.attribute]}{s.tp ? ` · +${s.tp} TP` : ""}
            {open && item.alt && item.progress === 0 && (
              <button className="ml-2 text-holo2 hover:underline" disabled={busy} onClick={onToggleAlt}>
                ↺ {item.usingAlt ? "voltar ao original" : altLabel}
              </button>
            )}
          </div>
        </div>
        <span className="display text-lg font-bold" style={{ color: accent }}>
          {isCheck ? (ok ? "FEITO" : "PENDENTE") : `[ ${fmt(s.unit, item.progress)} / ${fmt(s.unit, s.target)}${UNIT[s.unit]} ]`}
        </span>
      </div>
      {!isCheck && (
        <div className="bar mt-2">
          <i style={{ width: `${pct}%`, background: accent, boxShadow: ok ? `0 0 10px ${accent}` : "none" }} />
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
