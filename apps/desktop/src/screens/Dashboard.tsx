import { useCallback, useEffect, useRef, useState } from "react";
import type { Dashboard as DashboardData, Grant, HunterSystem, MatchInput, NewQuestInput } from "@hunter/core";
import { DailyQuestPanel } from "../components/DailyQuestPanel.tsx";
import { errorMessage } from "../components/errors.ts";
import { HistoryPanel } from "../components/HistoryPanel.tsx";
import { ATTRIBUTE_LABEL } from "../components/labels.ts";
import { MatchLog } from "../components/MatchLog.tsx";
import { ProgressPanel, TrackerPanel } from "../components/TrackerPanel.tsx";
import { fetchHenrikMatches } from "../platform/henrik.ts";
import { NextMission } from "../components/NextMission.tsx";
import { PlayerCard, RankPanel } from "../components/PlayerCard.tsx";
import { QuestList } from "../components/QuestList.tsx";
import { QuickAdd } from "../components/QuickAdd.tsx";
import { RewardFlash, type Flash } from "../components/RewardFlash.tsx";
import { SystemQuests } from "../components/SystemQuests.tsx";
import { Clock, SystemFeed } from "../components/SystemFeed.tsx";
import { TrainingSetup } from "../components/TrainingSetup.tsx";
import { deliverReminders } from "../platform/reminders.ts";
import { StreakPanel } from "../components/StreakPanel.tsx";
import { Shop } from "./Shop.tsx";

interface Props {
  system: HunterSystem;
  playerId: string;
}

type View = "status" | "missions" | "matches" | "history" | "shop";
const TABS: [View, string][] = [
  ["status", "Status"],
  ["missions", "Missões"],
  ["matches", "Partidas"],
  ["history", "Histórico"],
  ["shop", "Loja"],
];

/**
 * Tela principal. Não tem regra de negócio: chama o HunterSystem e
 * redesenha com o que ele devolve.
 */
export function Dashboard({ system, playerId }: Props) {
  const [d, setD] = useState<DashboardData | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [view, setView] = useState<View>("status");
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    await system.syncTraining(playerId);
    const next = await system.getDashboard(playerId);
    setD(next);
    void deliverReminders([next.training.daily, next.training.kovaaks]).catch((e) => console.error("lembrete", e));
  }, [system, playerId]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 60_000);
    return () => clearInterval(t);
  }, [refresh]);

  const show = (f: Omit<Flash, "id">) => setFlash({ ...f, id: ++seq.current });

  async function act<T>(fn: () => Promise<T>): Promise<T | undefined> {
    if (busy) return undefined;
    setBusy(true);
    try {
      const r = await fn();
      await refresh();
      return r;
    } catch (err) {
      show({ kind: "error", title: "AÇÃO RECUSADA", lines: [errorMessage(err)] });
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  /** O aviso mais importante primeiro: rank > atributo > conquista > level > recompensa. */
  function celebrate(g: Grant, title: string) {
    if (g.rankChange) {
      show({ kind: "rank", title: `RANK ${g.rankChange.toRank}`, lines: [`${g.rankChange.fromRank} → ${g.rankChange.toRank}`, g.rankChange.reason] });
    } else if (g.gains.length) {
      show({ kind: "level", title: "ATRIBUTO EVOLUIU", lines: g.gains.map((x) => `${ATTRIBUTE_LABEL[x.attribute]} ${x.from} → ${x.to}`) });
    } else if (g.achievements.length) {
      show({ kind: "level", title: "CONQUISTA", lines: [...g.achievements.map((a) => a.title), `${title} · +${g.xp} XP · +${g.ap} AP`] });
    } else if (g.levelAfter.level > g.levelBefore) {
      show({ kind: "level", title: "LEVEL UP", lines: [`Level ${g.levelBefore} → ${g.levelAfter.level}`, `+${g.xp} XP · +${g.ap} AP`] });
    } else {
      show({ kind: "reward", title, lines: [`+${g.xp} XP${g.ap ? ` · +${g.ap} AP` : ""}`] });
    }
  }

  async function complete(questId: string) {
    const r = await act(() => system.completeQuest(questId));
    if (r?.status === "completed") celebrate(r, "MISSÃO CONCLUÍDA");
  }

  async function logDaily(dailyId: string, itemId: string, delta: number) {
    const r = await act(() => system.logDaily(dailyId, itemId, delta));
    if (r?.completedNow && r.grant) celebrate(r.grant, r.daily.kind === "kovaaks" ? "KOVAAKS CONCLUÍDO" : "AQUECIMENTO CONCLUÍDO");
  }

  async function logMatch(input: MatchInput) {
    const r = await act(() => system.logMatch(playerId, input));
    if (r && (r.grant.rankChange || r.grant.gains.length || r.grant.achievements.length)) celebrate(r.grant, "PARTIDA REGISTRADA");
    else if (r) {
      show({
        kind: "reward", title: "PARTIDA REGISTRADA",
        lines: [`+${r.grant.xp} XP`, ...(r.evaluation.length ? r.evaluation.map((e) => `${ATTRIBUTE_LABEL[e.attribute]} +${e.tp} TP`) : ["Nenhum critério atingido"])],
      });
    }
    return r !== undefined;
  }

  async function importMatches() {
    const r = await act(async () => {
      const s = await system.getIntegration(playerId);
      const json = await fetchHenrikMatches(s.riotId, s.region, s.apiKey);
      return system.importHenrikMatches(playerId, json);
    });
    if (!r) return;
    if (r.grant.rankChange || r.grant.gains.length || r.grant.achievements.length) celebrate(r.grant, "PARTIDAS IMPORTADAS");
    else show({ kind: "reward", title: "PARTIDAS IMPORTADAS", lines: [`${r.imported.length} nova(s) · ${r.duplicates} já registrada(s)`, `+${r.grant.xp} XP`] });
  }

  if (!d) return <div className="grid h-full place-items-center tag">[ Carregando status ]</div>;

  const t = d.training;
  const dailyHandlers = {
    busy,
    onLog: (dailyId: string, itemId: string, delta: number) => void logDaily(dailyId, itemId, delta),
    onToggleAlt: (dailyId: string, itemId: string) => void act(() => system.toggleDailyAlt(dailyId, itemId)),
  };
  const excuse = (dailyId: string, reason: string) => void act(() => system.excuseDaily(dailyId, reason));
  const onStep = (id: string, stepId: string) => void act(() => system.completeStep(id, stepId));

  return (
    <div className="mx-auto max-w-[1240px] px-4 pb-16 pt-5">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-3">
        <div className="flex flex-wrap items-center gap-5">
          <div className="display text-sm font-bold tracking-[0.3em]">
            HUNTER SYSTEM <span className="text-holo">· VALORANT</span>
          </div>
          <nav className="flex flex-wrap gap-1" role="tablist">
            {TABS.map(([v, label]) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                className="display px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em]"
                style={view === v ? { color: "var(--color-ink)", boxShadow: "inset 0 -2px 0 var(--color-holo)" } : { color: "var(--color-muted)" }}>
                {label}
              </button>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-4">
          <span className="display text-sm font-bold text-gold">{d.progression.apBalance.toLocaleString("pt-BR")} AP</span>
          <Clock />
        </div>
      </header>

      {view === "shop" && <Shop system={system} playerId={playerId} show={show} onChanged={() => void refresh()} />}
      {view === "matches" && (
        <div className="grid gap-4">
          <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
            <TrackerPanel d={d} busy={busy} onImport={() => void importMatches()}
              onSave={async (input) => (await act(async () => { await system.saveIntegration(playerId, input); return true; })) === true} />
            <ProgressPanel d={d} />
          </div>
          <MatchLog d={d} busy={busy} onLog={logMatch} />
        </div>
      )}
      {view === "history" && <HistoryPanel d={d} />}

      {view === "missions" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
          <div className="grid content-start gap-4">
            <SystemQuests weekly={d.weekly} special={d.special} busy={busy} onStep={onStep} onComplete={(id) => void complete(id)} />
          </div>
          <div className="grid content-start gap-4">
            <NextMission d={d} busy={busy} onStart={(id) => void act(() => system.startQuest(id))} onStep={onStep} onComplete={(id) => void complete(id)} />
            <QuickAdd busy={busy} onCreate={async (input: Omit<NewQuestInput, "playerId">) => (await act(() => system.createQuest({ ...input, playerId }))) !== undefined} />
            <QuestList quests={d.openQuests} nextId={d.nextQuest?.id ?? null} completedToday={d.completedToday} busy={busy} onComplete={(id) => void complete(id)} />
          </div>
        </div>
      )}

      {view === "status" && (
        <div className="grid gap-4 lg:grid-cols-[300px_1fr_300px]">
          <div className="grid content-start gap-4">
            <PlayerCard d={d} />
            {t.configured && <StreakPanel s={d.streaks} />}
          </div>
          <div className="grid content-start gap-4">
            {!t.configured && (
              <TrainingSetup busy={busy} onSubmit={(baseline, sleepTime) => void act(() => system.setupTraining(playerId, { baseline, sleepTime }))} />
            )}
            {t.daily && <DailyQuestPanel daily={t.daily} {...dailyHandlers} onExcuse={excuse} />}
            {t.kovaaks && <DailyQuestPanel daily={t.kovaaks} {...dailyHandlers} onExcuse={excuse} />}
            {d.special && (
              <section className="holo">
                <div className="tag" style={{ color: "var(--color-gold)" }}>[ Desafio especial ]</div>
                <div className="display mt-1 text-lg font-bold">{d.special.title}</div>
                <p className="text-xs text-muted">{d.special.description}</p>
                <button className="btn btn-ghost mt-2 px-3 py-1 text-xs" onClick={() => setView("missions")}>Ver missões</button>
              </section>
            )}
          </div>
          <div className="grid content-start gap-4">
            <RankPanel d={d} busy={busy} onSetValorant={(radiant, valorantElo) => void (async () => {
              const g = await act(() => system.setValorantStatus(playerId, { radiant, valorantElo }));
              if (g?.rankChange) celebrate(g, "");
            })()} />
            <SystemFeed items={d.notifications} />
          </div>
        </div>
      )}

      <RewardFlash flash={flash} onDone={() => setFlash(null)} />
    </div>
  );
}
