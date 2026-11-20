import { DomainError } from "../errors.ts";
import { Hlc } from "../hlc.ts";
import type { Clock, IdGenerator } from "../ports.ts";
import { levelFromTotalXp, type LevelInfo } from "../progression/curve.ts";
import type { ProgressionEvent } from "../progression/events.ts";
import { applyEvent, project, type ProgressionState } from "../progression/projection.ts";
import { RANKS, rankStatus, type Rank, type RankStatus } from "../progression/ranks.ts";
import { ATTRIBUTE_INFO, ATTRIBUTES, DEFAULT_BASELINE, isAttribute, ATTRIBUTE_MAX, type Attribute, type AttributeMap } from "../attributes.ts";
import { DEFAULT_TRAINING, pendingGains, trainingProgress, type AttributeGain, type TrainingConfig } from "../progression/training.ts";
import { ACHIEVEMENTS, newlyMet, type AchievementDef } from "../progression/achievements.ts";
import { applyDailySoftCap } from "../progression/rewards.ts";
import { evaluateMatch, matchXp, summarizeMatches, validateMatch, type Match, type MatchGain, type MatchInput, type MatchSummary } from "../matches/match.ts";
import { HENRIK_REGIONS, parseHenrikMatches, parseRiotId } from "../matches/henrik.ts";
import { compareRecent, rankGate, type ProgressComparison, type RankGateCheck } from "../matches/progress.ts";
import { pickSpecial, pickWeekly, type QuestTemplate } from "../quests/valorantQuests.ts";
import { DEFAULT_REWARDS, type RewardConfig } from "../progression/rewards.ts";
import {
  completeStep,
  createQuest,
  nextStep,
  planQuestCompletion,
  selectNextQuest,
  startQuest,
  type NewQuestInput,
  type Quest,
  type QuestStep,
} from "../quests/quest.ts";
import { addDays, daysBetween, gameDayKey, parseHHMM, weekStartOf, zonedTimeToUtc } from "../time.ts";
import { KOVAAKS_DONE_BEFORE_APP, KOVAAKS_MINUTES, KOVAAKS_UNLOCK_MINUTES } from "../daily/catalog.ts";
import {
  adjustLevels,
  buildDaily,
  buildKovaaks,
  deadlineFor,
  evaluateWeek,
  excuseDaily,
  failDaily,
  initialLevels,
  logProgress,
  planDailyRewardEvents,
  planFailureEvents,
  streakView,
  toggleAlt,
  type DailyQuest,
  type Levels,
  type StreakView,
} from "../daily/daily.ts";
import {
  apEconomy,
  checkPurchase,
  createReward,
  daysToAfford,
  effectiveStatus,
  inflationAlert,
  isGamingReward,
  purchaseKey,
  refundKey,
  shopLock,
  suggestedPrice,
  tooExpensiveAlert,
  type ApEconomy,
  type NewRewardInput,
  type PurchaseCheck,
  type Reward,
  type RewardCategory,
  type RewardTier,
  type RewardTransaction,
  type ShopLock,
} from "../economy/shop.ts";
import type { IntegrationSettings, Player, RankChange, Store, SystemNotification, UnitOfWork } from "./store.ts";

/** Sobe quando uma regra de cálculo de XP/AP mudar. Fica gravado em cada evento. */
export const RULE_VERSION = 1;

/** Quantos eventos de evolução o painel mostra no histórico. */
export const HISTORY_LIMIT = 40;

/** A partir de quantos dias sem abrir o app vale o Return Protocol (sem penalidade). */
export const RETURN_PROTOCOL_DAYS = 3;

export interface HunterSystemDeps {
  store: Store;
  clock: Clock;
  ids: IdGenerator;
  deviceId: string;
  rewards?: RewardConfig;
  training?: TrainingConfig;
}

export interface AwakenInput {
  name: string;
  timeZone: string;
  wakeTime: string;
  /** Atributos iniciais (0..100). Sem isso usa a linha de base de 2026-11-09. */
  baseline?: AttributeMap;
  valorantElo?: string;
  radiant?: boolean;
}

export interface TrainingSetupInput {
  /** Máximo atual por atividade (código → valor). null/0 = não sabe. */
  baseline: Partial<Record<string, number | null>>;
  sleepTime: string;
}

export interface Grant {
  events: ProgressionEvent[];
  xp: number;
  ap: number;
  levelBefore: number;
  levelAfter: LevelInfo;
  /** Atributos que subiram +1 nesta ação, com o motivo. */
  gains: AttributeGain[];
  rankChange: RankChange | null;
  achievements: AchievementDef[];
}

export interface ImportResult {
  imported: Match[];
  duplicates: number;
  skipped: { externalId: string | null; reason: string }[];
  grant: Grant;
}

export interface IntegrationView {
  riotId: string;
  region: IntegrationSettings["region"];
  hasKey: boolean;
  rankGate: boolean;
  lastImportAt: string | null;
}

/** Rank que já seria o novo, mas está segurado pela trava de partidas. */
export interface RankHold {
  target: Rank;
  gate: RankGateCheck;
}

export interface MatchLogResult {
  match: Match;
  evaluation: MatchGain[];
  grant: Grant;
}

export interface HistoryEntry {
  id: string;
  at: string;
  type: ProgressionEvent["type"];
  attribute: Attribute | null;
  amount: number;
  source: ProgressionEvent["sourceType"];
  reason: string | null;
}

export interface AchievementView {
  code: string;
  title: string;
  description: string;
  xp: number;
  ap: number;
  unlockedAt: string | null;
}

export type CompleteResult =
  | { status: "already_completed"; quest: Quest }
  | ({ status: "completed"; quest: Quest } & Grant);

export interface DailyLogResult {
  daily: DailyQuest;
  completedNow: boolean;
  grant: Grant | null;
}

export interface TrainingState {
  configured: boolean;
  /** Aquecimento obrigatório (cadeia). */
  daily: DailyQuest | null;
  /** Tarefa do Kovaaks do dia, libera às 19:00. */
  kovaaks: DailyQuest | null;
  levels: Levels;
}

/** Sequência de dias: aquecimento (verde) e Kovaaks (amarelo). */
export interface Streaks {
  warmup: StreakView;
  kovaaks: StreakView;
}

export interface Dashboard {
  player: Player;
  level: LevelInfo;
  progression: ProgressionState;
  nextQuest: Quest | null;
  nextAction: QuestStep | null;
  openQuests: Quest[];
  completedToday: number;
  gameDay: string;
  notifications: SystemNotification[];
  rank: RankStatus;
  trainingProgress: Record<Attribute, { have: number; need: number | null }>;
  weekly: Quest[];
  special: Quest | null;
  matchSummary: MatchSummary;
  recentMatches: Match[];
  progress: ProgressComparison;
  rankHold: RankHold | null;
  integration: IntegrationView;
  history: HistoryEntry[];
  rankChanges: RankChange[];
  achievements: AchievementView[];
  training: TrainingState;
  streaks: Streaks;
}

export interface ShopItem {
  reward: Reward;
  check: PurchaseCheck;
  daysToAfford: number | null;
  tooExpensive: boolean;
}

export interface ShopView {
  balance: number;
  economy: ApEconomy;
  lock: ShopLock;
  categories: RewardCategory[];
  items: ShopItem[];
  transactions: RewardTransaction[];
  inflation: boolean;
  suggested: Record<RewardTier, number>;
}

export type PurchaseResult = {
  status: "purchased" | "already_purchased";
  transaction: RewardTransaction;
  balance: number;
};

/** Quantas quests abertas o dashboard mostra. Lista curta de propósito. */
export const DASHBOARD_QUEST_LIMIT = 5;

/**
 * Fachada do Core: a UI só conversa com esta classe.
 * Cada método de escrita roda numa transação.
 */
export class HunterSystem {
  private readonly hlc: Hlc;

  constructor(private readonly deps: HunterSystemDeps) {
    this.hlc = new Hlc(deps.deviceId);
  }

  private now(): Date {
    return this.deps.clock.now();
  }

  private notification(playerId: string, kind: SystemNotification["kind"], title: string, body: string): SystemNotification {
    return { id: this.deps.ids.next(), playerId, kind, title, body, createdAt: this.now().toISOString(), readAt: null };
  }

  private gameDay(p: Player): string {
    return gameDayKey(this.now(), p.timeZone, p.dayBoundaryMinutes);
  }

  private deadline(p: Player, gameDay: string): Date {
    return deadlineFor(gameDay, p.sleepMinutes, p.dayBoundaryMinutes, p.timeZone);
  }

  /* ───────────── jogador ───────────── */

  /** Awakening mínimo: nome, fuso e horário de acordar. */
  async awaken(input: AwakenInput): Promise<Player> {
    const name = input.name.trim();
    if (!name) throw new DomainError("name_required", "O Hunter precisa de um nome");
    if (name.length > 40) throw new DomainError("name_too_long", "Nome com mais de 40 caracteres");
    try {
      new Intl.DateTimeFormat("en", { timeZone: input.timeZone });
    } catch {
      throw new DomainError("invalid_timezone", `Fuso horário inválido: ${input.timeZone}`);
    }
    const boundary = parseHHMM(input.wakeTime);
    const baseline = input.baseline ?? DEFAULT_BASELINE;
    for (const a of ATTRIBUTES) {
      const v = baseline[a];
      if (!Number.isInteger(v) || v < 0 || v > ATTRIBUTE_MAX) {
        throw new DomainError("invalid_baseline", `${ATTRIBUTE_INFO[a].name}: use um número inteiro de 0 a ${ATTRIBUTE_MAX}`);
      }
    }
    const elo = (input.valorantElo ?? "").trim().slice(0, 40);
    return this.deps.store.transaction(async (uow) => {
      if (await uow.players.first()) throw new DomainError("already_awakened", "Já existe um Hunter neste dispositivo");
      const t = this.now().toISOString();
      const player: Player = {
        id: this.deps.ids.next(),
        name,
        timeZone: input.timeZone,
        dayBoundaryMinutes: boundary,
        rank: "E",
        createdAt: t,
        awakenedAt: t,
        sleepMinutes: 23 * 60,
        trainingSetupAt: null,
        radiant: input.radiant ?? false,
        valorantElo: elo,
      };
      await uow.players.insert(player);
      // Linha de base vira evento no ledger: o histórico mostra de onde cada número veio.
      const now = this.now();
      const day = this.gameDay(player);
      const events: ProgressionEvent[] = ATTRIBUTES.filter((a) => baseline[a] > 0).map((a) => ({
        id: this.deps.ids.next(), playerId: player.id, type: "attr_granted", amount: baseline[a], attribute: a,
        sourceType: "baseline", sourceId: player.id, idempotencyKey: `baseline:${player.id}:${a}`,
        occurredAt: now.toISOString(), gameDay: day, hlc: this.hlc.tick(now.getTime()), deviceId: this.deps.deviceId,
        ruleVersion: RULE_VERSION, reason: "Linha de base informada no Despertar",
      }));
      await this.grant(uow, player, events, { convertTraining: false, checkAchievements: false, rankReason: "Despertar: rank a partir da linha de base" });
      const final = (await uow.players.get(player.id))!;
      const st = rankStatus(baseline, player.radiant);
      await uow.notifications.insert(
        this.notification(player.id, "info", "Despertar concluído",
          `Agente identificado: ${name}. Rank calculado: ${st.calculated}${st.penaltyApplied ? ` · −1 por não ser Radiant · Rank atual: ${st.final}` : `. Rank atual: ${st.final}`}. Level: 1.`),
      );
      return final;
    });
  }

  async getPlayer(): Promise<Player | null> {
    return this.deps.store.read((uow) => uow.players.first());
  }

  /* ───────────── XP compartilhado ───────────── */

  private sysEvent(player: Player, partial: Pick<ProgressionEvent, "type" | "amount" | "attribute" | "sourceType" | "sourceId" | "idempotencyKey" | "reason">): ProgressionEvent {
    const now = this.now();
    return {
      ...partial, id: this.deps.ids.next(), playerId: player.id, occurredAt: now.toISOString(),
      gameDay: this.gameDay(player), hlc: this.hlc.tick(now.getTime()), deviceId: this.deps.deviceId, ruleVersion: RULE_VERSION,
    };
  }

  /**
   * Grava eventos, converte treino acumulado em +1 de atributo, recalcula o
   * rank, verifica conquistas e avisa level up. Sempre dentro de uma transação.
   */
  private async grant(
    uow: UnitOfWork, player: Player, events: ProgressionEvent[],
    opts: { convertTraining?: boolean; checkAchievements?: boolean; rankReason?: string; recheckRank?: boolean } = {},
  ): Promise<Grant> {
    const before = await uow.progression.getState(player.id);
    const levelBefore = levelFromTotalXp(before.totalXp).level;
    const all: ProgressionEvent[] = [];
    let state = before;
    const append = async (es: ProgressionEvent[]) => {
      if (es.length === 0) return;
      await uow.progression.appendEvents(es);
      state = es.reduce(applyEvent, state);
      all.push(...es);
    };
    await append(events);

    // 1. Treino → atributo. No máximo um +1 por atributo por dia.
    const gains: AttributeGain[] = [];
    if (opts.convertTraining !== false) {
      const today = await uow.progression.dailyTotals(player.id, this.gameDay(player));
      for (const gain of pendingGains(state.stats, state.training, today.attrGains, this.deps.training ?? DEFAULT_TRAINING)) {
        const key = `training:${player.id}:${gain.attribute}:to:${gain.to}`;
        await append([
          this.sysEvent(player, { type: "train_spent", amount: gain.cost, attribute: gain.attribute, sourceType: "training", sourceId: player.id, idempotencyKey: `${key}:spent`, reason: gain.reason }),
          this.sysEvent(player, { type: "attr_granted", amount: 1, attribute: gain.attribute, sourceType: "training", sourceId: player.id, idempotencyKey: key, reason: gain.reason }),
        ]);
        gains.push(gain);
        await uow.notifications.insert(this.notification(player.id, "level_up", "Atributo evoluiu", gain.reason));
      }
    }

    // 2. Rank (média dos atributos, −1 sem Radiant).
    const rankChange = await this.syncRank(uow, player, state.stats,
      opts.rankReason ?? (gains.length ? `Evolução: ${gains.map((g) => g.reason).join("; ")}` : "Recalculado"),
      opts.rankReason === undefined);

    // 3. Conquistas. Podem dar XP, que pode liberar a conquista de level: repete até estabilizar.
    const achievements: AchievementDef[] = [];
    if (opts.checkAchievements !== false) {
      const unlocked = new Set((await uow.achievements.list(player.id)).map((a) => a.code));
      for (let round = 0; round < 4; round++) {
        const fresh = (await uow.players.get(player.id)) ?? player;
        const facts = await this.achievementFacts(uow, fresh, state);
        const met = newlyMet(facts, unlocked);
        if (met.length === 0) break;
        for (const a of met) {
          unlocked.add(a.code);
          achievements.push(a);
          await uow.achievements.insert({ id: this.deps.ids.next(), playerId: player.id, code: a.code, at: this.now().toISOString() });
          const why = `Conquista: ${a.title}`;
          const es: ProgressionEvent[] = [];
          if (a.xp > 0) es.push(this.sysEvent(player, { type: "xp_granted", amount: a.xp, attribute: null, sourceType: "achievement", sourceId: a.code, idempotencyKey: `achievement:${player.id}:${a.code}:xp`, reason: why }));
          if (a.ap > 0) es.push(this.sysEvent(player, { type: "ap_granted", amount: a.ap, attribute: null, sourceType: "achievement", sourceId: a.code, idempotencyKey: `achievement:${player.id}:${a.code}:ap`, reason: why }));
          await append(es);
          await uow.notifications.insert(this.notification(player.id, "reward", "Conquista desbloqueada", `${a.title} · ${a.description}`));
        }
      }
    }

    await uow.progression.saveState(player.id, state);
    const levelAfter = levelFromTotalXp(state.totalXp);
    if (levelAfter.level > levelBefore) {
      await uow.notifications.insert(this.notification(player.id, "level_up", "Level up", `Level ${levelBefore} → ${levelAfter.level}.`));
    }
    const sum = (t: ProgressionEvent["type"]) => all.filter((e) => e.type === t).reduce((acc, e) => acc + e.amount, 0);
    return { events: all, xp: sum("xp_granted"), ap: sum("ap_granted"), levelBefore, levelAfter, gains, rankChange, achievements };
  }

  private async achievementFacts(uow: UnitOfWork, player: Player, state: ProgressionState) {
    return {
      level: levelFromTotalXp(state.totalXp).level,
      dailiesCompleted: await uow.dailies.countCompleted(player.id),
      matchesLogged: await uow.matches.count(player.id),
      specialsCompleted: await uow.quests.countCompletedByCategoryPrefix(player.id, "special:"),
      weekliesCompleted: await uow.quests.countCompletedByCategoryPrefix(player.id, "weekly:"),
      highestAttribute: Math.max(...ATTRIBUTES.map((a) => state.stats[a])),
      rank: player.rank,
      radiant: player.radiant,
    };
  }

  private async integrationOf(uow: UnitOfWork, playerId: string): Promise<IntegrationSettings> {
    return (await uow.integration.get(playerId)) ?? { riotId: "", region: "br", apiKey: "", rankGate: true, lastImportAt: null };
  }

  /** Trava de rank: só vale para subida por evolução e se estiver ligada. */
  private async rankHoldFor(uow: UnitOfWork, player: Player, target: Rank): Promise<RankHold | null> {
    if (RANKS.indexOf(target) <= RANKS.indexOf(player.rank)) return null;
    if (!(await this.integrationOf(uow, player.id)).rankGate) return null;
    const gate = rankGate(compareRecent(await uow.matches.list(player.id, 2 * 10 + 50)));
    return gate.allowed ? null : { target, gate };
  }

  /**
   * Recalcula o rank e registra a mudança, se houver. Subida por evolução
   * passa pela trava das partidas; Despertar e Radiant não.
   */
  private async syncRank(uow: UnitOfWork, player: Player, stats: AttributeMap, reason: string, gated = false): Promise<RankChange | null> {
    const fresh = (await uow.players.get(player.id)) ?? player;
    const st = rankStatus(stats, fresh.radiant);
    if (st.final === fresh.rank) return null;
    if (gated) {
      const hold = await this.rankHoldFor(uow, fresh, st.final);
      if (hold) {
        await uow.notifications.insert(this.notification(player.id, "warning", `Rank ${st.final} segurado`,
          `Os atributos já dão rank ${st.final}, mas ele só sobe com as partidas confirmando. ${hold.gate.reason}.`));
        return null;
      }
    }
    const change: RankChange = {
      id: this.deps.ids.next(), playerId: player.id, fromRank: fresh.rank, toRank: st.final, calculated: st.calculated,
      average: st.average, radiant: fresh.radiant, reason, at: this.now().toISOString(),
    };
    await uow.rankChanges.insert(change);
    await uow.players.updateRank(player.id, st.final);
    const detail = st.penaltyApplied ? ` (calculado ${st.calculated}, −1 por não ser Radiant)` : "";
    await uow.notifications.insert(
      this.notification(player.id, "rank_up", "Classificação atualizada", `Rank ${fresh.rank} → ${st.final}${detail}. Média dos atributos: ${st.average.toLocaleString("pt-BR")}.`),
    );
    return change;
  }

  /* ───────────── Valorant: Radiant, elo e partidas ───────────── */

  /** Marca ou desmarca Radiant. É o único jeito de tirar a penalidade de −1 no rank. */
  async setValorantStatus(playerId: string, input: { radiant: boolean; valorantElo: string }): Promise<Grant> {
    return this.deps.store.transaction(async (uow) => {
      const player = await this.mustPlayer(uow, playerId);
      const elo = input.valorantElo.trim().slice(0, 40);
      await uow.players.updateValorant(playerId, input.radiant, elo);
      if (input.radiant !== player.radiant) {
        await uow.notifications.insert(this.notification(playerId, "info", input.radiant ? "Radiant confirmado" : "Radiant removido",
          input.radiant ? "Penalidade de −1 no rank removida." : "Penalidade de −1 no rank volta a valer."));
      }
      return this.grant(uow, { ...player, radiant: input.radiant, valorantElo: elo }, [], {
        convertTraining: false,
        rankReason: input.radiant ? "Radiant marcado: penalidade de −1 removida" : "Radiant desmarcado: penalidade de −1 aplicada",
      });
    });
  }

  /** Grava a partida e devolve os eventos de XP e treino que ela gera. Não concede ainda. */
  private async recordMatch(
    uow: UnitOfWork, player: Player, input: MatchInput, xpSoFarToday: number,
    origin: { externalId: string | null; source: Match["source"] },
  ): Promise<{ match: Match; evaluation: MatchGain[]; events: ProgressionEvent[]; xp: number }> {
    const now = this.now();
    const match: Match = {
      id: this.deps.ids.next(), playerId: player.id, externalId: origin.externalId, source: origin.source,
      playedAt: input.playedAt ? new Date(input.playedAt).toISOString() : now.toISOString(),
      mode: input.mode, map: input.map.trim().slice(0, 30), agent: input.agent.trim().slice(0, 30), result: input.result,
      kills: input.kills, deaths: input.deaths, assists: input.assists,
      roundsWon: input.roundsWon ?? null, roundsLost: input.roundsLost ?? null, acs: input.acs ?? null,
      hsPct: input.hsPct ?? null, adr: input.adr ?? null, firstBloods: input.firstBloods ?? null, clutches: input.clutches ?? null,
      notes: (input.notes ?? "").trim().slice(0, 300), createdAt: now.toISOString(),
    };
    await uow.matches.insert(match);
    const evaluation = evaluateMatch(match);
    const xp = applyDailySoftCap(matchXp(match), xpSoFarToday, this.deps.rewards ?? DEFAULT_REWARDS);
    const key = `match:${match.id}`;
    const where = `${origin.source === "henrik" ? "Partida importada" : "Partida lançada"}: ${match.agent} em ${match.map}`;
    const events: ProgressionEvent[] = [];
    if (xp > 0) events.push(this.sysEvent(player, { type: "xp_granted", amount: xp, attribute: null, sourceType: "match", sourceId: match.id, idempotencyKey: `${key}:xp`, reason: where }));
    const byAttr = new Map<Attribute, MatchGain[]>();
    for (const g of evaluation) byAttr.set(g.attribute, [...(byAttr.get(g.attribute) ?? []), g]);
    for (const [attr, list] of byAttr) {
      events.push(this.sysEvent(player, {
        type: "train_granted", amount: list.reduce((acc, g) => acc + g.tp, 0), attribute: attr, sourceType: "match", sourceId: match.id,
        idempotencyKey: `${key}:train:${attr}`, reason: list.map((g) => g.reason).join(" · "),
      }));
    }
    return { match, evaluation, events, xp };
  }

  /** Lança uma partida. As estatísticas vêm do jogador; o System só aplica as regras de avaliação. */
  async logMatch(playerId: string, input: MatchInput): Promise<MatchLogResult> {
    validateMatch(input);
    return this.deps.store.transaction(async (uow) => {
      const player = await this.mustPlayer(uow, playerId);
      const today = await uow.progression.dailyTotals(playerId, this.gameDay(player));
      const { match, evaluation, events } = await this.recordMatch(uow, player, input, today.xp, { externalId: null, source: "manual" });
      const g = await this.grant(uow, player, events, { recheckRank: true });
      await uow.notifications.insert(this.notification(playerId, "reward", "Partida registrada",
        evaluation.length ? `${evaluation.length} critério(s) atingido(s). +${g.xp} XP.` : `Nenhum critério atingido. +${g.xp} XP pelo registro.`));
      return { match, evaluation, grant: g };
    });
  }

  /* ───────────── integração HenrikDev ───────────── */

  async getIntegration(playerId: string): Promise<IntegrationSettings> {
    return this.deps.store.read((uow) => this.integrationOf(uow, playerId));
  }

  /** Salva Riot ID, região, chave e a trava de rank. Chave vazia mantém a que já estava salva. */
  async saveIntegration(playerId: string, input: { riotId: string; region: IntegrationSettings["region"]; apiKey: string; rankGate: boolean }): Promise<void> {
    const riotId = input.riotId.trim();
    if (riotId && !parseRiotId(riotId)) throw new DomainError("invalid_riot_id", "Use o formato Nick#TAG");
    if (!(HENRIK_REGIONS as readonly string[]).includes(input.region)) throw new DomainError("invalid_region", "Região inválida");
    const key = input.apiKey.trim();
    if (key.length > 200 || /\s/.test(key)) throw new DomainError("invalid_key", "Chave da API inválida");
    await this.deps.store.transaction(async (uow) => {
      await this.mustPlayer(uow, playerId);
      const cur = await this.integrationOf(uow, playerId);
      await uow.integration.save(playerId, { ...cur, riotId, region: input.region, apiKey: key || cur.apiKey, rankGate: input.rankGate });
      if (cur.rankGate !== input.rankGate) {
        await uow.notifications.insert(this.notification(playerId, "info", input.rankGate ? "Trava de rank ligada" : "Trava de rank desligada",
          input.rankGate ? "O rank só sobe por evolução se as partidas recentes não piorarem." : "O rank sobe só pelos atributos."));
      }
      // Desligar a trava pode liberar um rank que estava segurado.
      const state = await uow.progression.getState(playerId);
      await this.syncRank(uow, (await uow.players.get(playerId))!, state.stats, "Trava de rank revista", true);
    });
  }

  /**
   * Importa a resposta da HenrikDev (já baixada pela plataforma). Partida que
   * já existe não entra de novo. Tudo numa transação.
   */
  async importHenrikMatches(playerId: string, json: unknown): Promise<ImportResult> {
    return this.deps.store.transaction(async (uow) => {
      const player = await this.mustPlayer(uow, playerId);
      const integ = await this.integrationOf(uow, playerId);
      const id = parseRiotId(integ.riotId);
      if (!id) throw new DomainError("riot_id_required", "Salve o seu Riot ID (Nick#TAG) antes de importar");
      const parsed = parseHenrikMatches(json, id.name, id.tag);
      const imported: Match[] = [];
      const events: ProgressionEvent[] = [];
      const skipped = [...parsed.skipped];
      let duplicates = 0;
      let xpToday = (await uow.progression.dailyTotals(playerId, this.gameDay(player))).xp;
      // Da mais antiga para a mais recente, para o histórico ficar em ordem.
      for (const m of [...parsed.matches].sort((x, y) => x.input.playedAt.localeCompare(y.input.playedAt))) {
        if (await uow.matches.existsExternal(playerId, m.externalId)) {
          duplicates++;
          continue;
        }
        try {
          validateMatch(m.input);
        } catch (e) {
          skipped.push({ externalId: m.externalId, reason: e instanceof Error ? e.message : String(e) });
          continue;
        }
        const r = await this.recordMatch(uow, player, m.input, xpToday, { externalId: m.externalId, source: "henrik" });
        xpToday += r.xp;
        imported.push(r.match);
        events.push(...r.events);
      }
      const g = await this.grant(uow, player, events, { recheckRank: true });
      await uow.integration.save(playerId, { ...integ, lastImportAt: this.now().toISOString() });
      await uow.notifications.insert(this.notification(playerId, "reward", "Partidas importadas",
        `${imported.length} nova(s), ${duplicates} já registrada(s), ${skipped.length} ignorada(s). +${g.xp} XP.`));
      return { imported, duplicates, skipped, grant: g };
    });
  }

  /* ───────────── semanais e desafios especiais ───────────── */

  private templateQuest(player: Player, t: QuestTemplate, kind: "side" | "special", category: string, dueAt: string | null): NewQuestInput {
    return {
      playerId: player.id, title: t.title, description: t.description, kind, category, attribute: t.attribute,
      secondaryAttribute: t.secondary, difficulty: t.difficulty, dueAt, priority: kind === "special" ? 2 : 1, origin: "system", steps: t.steps,
    };
  }

  /** Gera as semanais da semana e um desafio especial, sempre pelos atributos mais baixos. Idempotente. */
  private async syncSystemQuests(uow: UnitOfWork, player: Player): Promise<void> {
    const now = this.now();
    const today = this.gameDay(player);
    const week = weekStartOf(today);
    // Semanais vencidas viram "expired". Sem penalidade: são extras.
    for (const q of await uow.quests.listByCategoryPrefix(player.id, "weekly:")) {
      if ((q.status === "available" || q.status === "in_progress") && q.dueAt && Date.parse(q.dueAt) <= now.getTime()) {
        await uow.quests.update({ ...q, status: "expired", updatedAt: now.toISOString() });
        await uow.history.insert({ id: this.deps.ids.next(), questId: q.id, from: q.status, to: "expired", at: now.toISOString(), reason: "week_ended" });
      }
    }
    const state = await uow.progression.getState(player.id);
    if ((await uow.quests.listByCategoryPrefix(player.id, `weekly:${week}:`)).length === 0) {
      const due = this.deadline(player, addDays(week, 6)).toISOString();
      for (const t of pickWeekly(state.stats, week)) {
        const q = createQuest(this.templateQuest(player, t, "side", `weekly:${week}:${t.code}`, due), { now, ids: this.deps.ids });
        await uow.quests.insert(q);
        await uow.history.insert({ id: this.deps.ids.next(), questId: q.id, from: null, to: q.status, at: q.createdAt, reason: "system_weekly" });
      }
      await uow.notifications.insert(this.notification(player.id, "info", "Missões semanais", "3 missões novas para os seus atributos mais baixos."));
    }
    const specials = await uow.quests.listByCategoryPrefix(player.id, "special:");
    if (!specials.some((q) => q.status === "available" || q.status === "in_progress")) {
      const done = new Set(specials.filter((q) => q.status === "completed").map((q) => q.category.slice("special:".length)));
      const t = pickSpecial(state.stats, levelFromTotalXp(state.totalXp).level, done);
      if (t) {
        const q = createQuest(this.templateQuest(player, t, "special", `special:${t.code}`, null), { now, ids: this.deps.ids });
        await uow.quests.insert(q);
        await uow.history.insert({ id: this.deps.ids.next(), questId: q.id, from: null, to: q.status, at: q.createdAt, reason: "system_special" });
        await uow.notifications.insert(this.notification(player.id, "info", "Desafio especial", t.title));
      }
    }
  }

  /* ───────────── quests avulsas ───────────── */

  async createQuest(input: NewQuestInput): Promise<Quest> {
    return this.deps.store.transaction(async (uow) => {
      if (!(await uow.players.get(input.playerId))) throw new DomainError("player_not_found", "Jogador não encontrado");
      const q = createQuest(input, { now: this.now(), ids: this.deps.ids });
      await uow.quests.insert(q);
      await uow.history.insert({ id: this.deps.ids.next(), questId: q.id, from: null, to: q.status, at: q.createdAt, reason: "created" });
      return q;
    });
  }

  async startQuest(questId: string): Promise<Quest> {
    return this.deps.store.transaction(async (uow) => {
      const q = await this.mustGet(uow, questId);
      const next = startQuest(q, this.now());
      if (next !== q) {
        await uow.quests.update(next);
        await uow.history.insert({ id: this.deps.ids.next(), questId, from: q.status, to: next.status, at: next.updatedAt, reason: "started" });
      }
      return next;
    });
  }

  async completeStep(questId: string, stepId: string): Promise<Quest> {
    return this.deps.store.transaction(async (uow) => {
      const q = await this.mustGet(uow, questId);
      const next = completeStep(q, stepId, this.now());
      if (next !== q) await uow.quests.update(next);
      if (next.status !== q.status) {
        await uow.history.insert({ id: this.deps.ids.next(), questId, from: q.status, to: next.status, at: next.updatedAt, reason: "step" });
      }
      return next;
    });
  }

  /**
   * Conclui a quest e concede XP, AP e atributos numa única transação.
   * Chamar duas vezes devolve `already_completed` e não gera XP de novo.
   */
  async completeQuest(questId: string): Promise<CompleteResult> {
    return this.deps.store.transaction(async (uow) => {
      const q = await this.mustGet(uow, questId);
      if (q.status === "completed") return { status: "already_completed", quest: q };
      const player = await this.mustPlayer(uow, q.playerId);
      const now = this.now();
      const gameDay = this.gameDay(player);
      const today = await uow.progression.dailyTotals(player.id, gameDay);
      const { quest, events } = planQuestCompletion(q, {
        now,
        gameDay,
        xpToday: today.xp,
        deviceId: this.deps.deviceId,
        ids: this.deps.ids,
        hlc: () => this.hlc.tick(now.getTime()),
        ruleVersion: RULE_VERSION,
        rewards: this.deps.rewards ?? DEFAULT_REWARDS,
      });
      const g = await this.grant(uow, player, events);
      await uow.quests.update(quest);
      await uow.history.insert({ id: this.deps.ids.next(), questId, from: q.status, to: "completed", at: quest.completedAt!, reason: "completed" });
      return { status: "completed", quest, ...g };
    });
  }

  /* ───────────── Treinamento Hunter (Daily Quest) ───────────── */

  /** Calibração: linha de base e horário de dormir. Pode refazer; sobrescreve as metas. */
  async setupTraining(playerId: string, input: TrainingSetupInput): Promise<Levels> {
    const sleep = parseHHMM(input.sleepTime);
    return this.deps.store.transaction(async (uow) => {
      const player = await this.mustPlayer(uow, playerId);
      const t = this.now().toISOString();
      const levels = initialLevels(input.baseline);
      await uow.levels.setAll(playerId, levels, t);
      await uow.players.updateTraining(playerId, sleep, player.trainingSetupAt ?? t);
      if (!player.trainingSetupAt) {
        await uow.notifications.insert(
          this.notification(playerId, "info", "Daily Quest ativada",
            "O aquecimento aparece todo dia no seu horário de acordar e o Kovaaks libera às 19:00. Hoje é dia de teste: nada é descontado."),
        );
      }
      return levels;
    });
  }

  /**
   * Coloca o dia em ordem: encerra o que venceu, registra dias perdidos,
   * desconta AP e TP de cada missão falhada, avalia a semana anterior e
   * gera o aquecimento e o Kovaaks de hoje. Idempotente: pode chamar quantas vezes quiser.
   */
  async syncTraining(playerId: string): Promise<TrainingState> {
    return this.deps.store.transaction(async (uow) => {
      const player = await this.mustPlayer(uow, playerId);
      await this.syncSystemQuests(uow, player);
      if (!player.trainingSetupAt) return { configured: false, daily: null, kovaaks: null, levels: {} };

      const now = this.now();
      const today = this.gameDay(player);
      const setupDay = gameDayKey(new Date(player.trainingSetupAt), player.timeZone, player.dayBoundaryMinutes);
      const failures: DailyQuest[] = [];

      // 1. Missões ativas que venceram.
      for (const d of await uow.dailies.listActive(playerId)) {
        if (now.getTime() < Date.parse(d.deadlineAt)) continue;
        const failed = failDaily(d, now);
        await uow.dailies.update(failed);
        if (failed.penalizable) failures.push(failed);
      }

      // 2. Dias em que o app nem foi aberto. A missão existe mesmo sem você olhar.
      const levels = await uow.levels.getAll(playerId);
      const last = await uow.dailies.latestDay(playerId, "daily");
      const lastKovaaks = await uow.dailies.latestDay(playerId, "kovaaks");
      let returnProtocol = false;
      if (last) {
        const gap = daysBetween(last, today) - 1;
        const missed = Math.min(gap, 14);
        returnProtocol = gap >= RETURN_PROTOCOL_DAYS;
        for (let i = 1; i <= missed; i++) {
          const day = addDays(last, i);
          const ghost = failDaily(
            buildDaily({
              playerId, gameDay: day, deadlineAt: this.deadline(player, day), now, levels,
              penalizable: !returnProtocol && day !== setupDay,
              ids: this.deps.ids,
            }),
            now,
          );
          await uow.dailies.insert(ghost);
          if (ghost.penalizable) failures.push(ghost);
        }
        if (returnProtocol) {
          await uow.notifications.insert(
            this.notification(playerId, "info", "Return Protocol",
              `${gap} dias sem registro. Nada foi descontado. Missão de hoje normal: comece pelo item mais fácil.`),
          );
        }
      }
      // Kovaaks: só conta dia perdido depois que a tarefa já existia.
      if (lastKovaaks) {
        const missed = Math.min(daysBetween(lastKovaaks, today) - 1, 14);
        for (let i = 1; i <= missed; i++) {
          const day = addDays(lastKovaaks, i);
          const ghost = failDaily(this.kovaaksQuest(player, day, levels, !returnProtocol && day !== setupDay), now);
          await uow.dailies.insert(ghost);
          if (ghost.penalizable) failures.push(ghost);
        }
      }

      // 3. Cada missão falhada desconta AP e TP. Sem Penalty Zone.
      for (const f of failures) await this.applyFailure(uow, player, f, today, now);

      // 4. Avaliação da semana anterior (sobe, mantém ou desce as metas).
      await this.evaluatePreviousWeek(uow, playerId, today, levels);

      // 5. Aquecimento de hoje.
      let daily = await uow.dailies.getByDay(playerId, today, "daily");
      if (!daily) {
        const lv = await uow.levels.getAll(playerId);
        daily = buildDaily({
          playerId, gameDay: today, deadlineAt: this.deadline(player, today), now, levels: lv,
          penalizable: today !== setupDay,
          ids: this.deps.ids,
        });
        await uow.dailies.insert(daily);
        await uow.notifications.insert(
          this.notification(playerId, "info", "Aquecimento disponível", `${daily.title}. Prazo: ${this.fmtTime(daily.deadlineAt, player)}.`),
        );
      }

      // 6. Kovaaks de hoje. O primeiro de todos (dia em que a tarefa chegou) não desconta.
      let kovaaks = await uow.dailies.getByDay(playerId, today, "kovaaks");
      if (!kovaaks) {
        kovaaks = this.kovaaksQuest(player, today, levels, lastKovaaks !== null && today !== setupDay);
        await uow.dailies.insert(kovaaks);
        await uow.notifications.insert(
          this.notification(playerId, "info", "Kovaaks de hoje", `${kovaaks.items[0]!.label}, ${kovaaks.items[0]!.target} min. Libera às 19:00.`),
        );
      }

      // 7. Dias do Kovaaks feitos antes do app: entram uma vez, só para a sequência (sem recompensa).
      for (const day of KOVAAKS_DONE_BEFORE_APP) {
        if (day >= today || (await uow.dailies.getByDay(playerId, day, "kovaaks"))) continue;
        const q = this.kovaaksQuest(player, day, levels, false);
        await uow.dailies.insert({
          ...q,
          title: `${q.title} (feito antes do app)`,
          status: "completed",
          completedAt: now.toISOString(),
          items: q.items.map((i) => ({ ...i, progress: i.target })),
        });
      }

      return { configured: true, daily, kovaaks, levels: await uow.levels.getAll(playerId) };
    });
  }

  /** Kovaaks do dia: libera às 19:00 no fuso do jogador e vence na hora de dormir. */
  private kovaaksQuest(player: Player, day: string, levels: Levels, penalizable: boolean): DailyQuest {
    const deadlineAt = this.deadline(player, day);
    const unlockAt = zonedTimeToUtc(day, KOVAAKS_UNLOCK_MINUTES, player.timeZone);
    // Se ele dorme antes de dar tempo de fazer, não tem como cobrar.
    const fits = deadlineAt.getTime() - unlockAt.getTime() >= KOVAAKS_MINUTES * 60_000;
    return buildKovaaks({
      playerId: player.id, gameDay: day, deadlineAt, unlockAt, now: this.now(), levels,
      penalizable: penalizable && fits, ids: this.deps.ids,
    });
  }

  private fmtTime(iso: string, p: Player): string {
    return new Intl.DateTimeFormat("pt-BR", { timeZone: p.timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  }

  /** Missão falhada: perde o AP que ela daria e 1 TP em cada atributo do que faltou. */
  private async applyFailure(uow: UnitOfWork, player: Player, failed: DailyQuest, today: string, now: Date): Promise<void> {
    const state = await uow.progression.getState(player.id);
    const events = planFailureEvents(failed, {
      now, gameDay: today, apBalance: state.apBalance, training: state.training, deviceId: this.deps.deviceId,
      ids: this.deps.ids, hlc: () => this.hlc.tick(now.getTime()), ruleVersion: RULE_VERSION, rewards: this.deps.rewards,
    });
    const name = failed.kind === "kovaaks" ? "Kovaaks" : "Aquecimento";
    if (events.length) await this.grant(uow, player, events, { convertTraining: false, checkAchievements: false });
    const ap = events.filter((e) => e.type === "ap_spent").reduce((acc, e) => acc + e.amount, 0);
    const tp = events.filter((e) => e.type === "train_spent").map((e) => ATTRIBUTE_INFO[e.attribute!].name);
    const lost = [ap > 0 ? `−${ap} AP` : null, tp.length ? `−1 TP em ${tp.join(", ")}` : null].filter(Boolean).join(" · ");
    await uow.notifications.insert(
      this.notification(player.id, "warning", `${name} não concluído`, `${failed.gameDay}. ${lost || "Nada a descontar (saldo zerado)."}`),
    );
  }

  private async evaluatePreviousWeek(uow: UnitOfWork, playerId: string, today: string, levels: Levels): Promise<void> {
    const prevWeek = weekStartOf(addDays(today, -7));
    if (await uow.weeklyEvaluations.exists(playerId, prevWeek)) return;
    const dailies = (await uow.dailies.listBetween(playerId, prevWeek, addDays(prevWeek, 6))).filter((d) => d.kind === "daily");
    if (dailies.length < 5) return; // semana incompleta (ex.: semana da calibração): não mexe nas metas
    const evaluation = evaluateWeek(dailies);
    const after = adjustLevels(levels, evaluation.verdict);
    await uow.levels.setAll(playerId, after, this.now().toISOString());
    await uow.weeklyEvaluations.insert({
      id: this.deps.ids.next(), playerId, weekStart: prevWeek, evaluation, levelsBefore: levels, levelsAfter: after,
      at: this.now().toISOString(),
    });
    const msg = {
      up: "Metas aumentadas para esta semana.",
      hold: "Metas mantidas.",
      down: "Metas reduzidas. Consistência primeiro, volume depois.",
    }[evaluation.verdict];
    await uow.notifications.insert(
      this.notification(playerId, "info", "Avaliação semanal", `${evaluation.completed}/7 dias concluídos. ${msg}`),
    );
  }

  /** Registra progresso num item (delta negativo desfaz). Conclui e premia quando tudo bate. */
  async logDaily(dailyId: string, itemId: string, delta: number): Promise<DailyLogResult> {
    return this.deps.store.transaction(async (uow) => {
      const d = await this.mustDaily(uow, dailyId);
      const player = await this.mustPlayer(uow, d.playerId);
      const now = this.now();
      const next = logProgress(d, itemId, delta, now);
      await uow.dailies.update(next);
      if (next.status !== "completed") return { daily: next, completedNow: false, grant: null };

      const gameDay = this.gameDay(player);
      const today = await uow.progression.dailyTotals(player.id, gameDay);
      const events = planDailyRewardEvents(next, {
        now, gameDay, xpToday: today.xp, deviceId: this.deps.deviceId,
        ids: this.deps.ids, hlc: () => this.hlc.tick(now.getTime()), ruleVersion: RULE_VERSION, rewards: this.deps.rewards,
      });
      const g = await this.grant(uow, player, events);

      await uow.notifications.insert(
        this.notification(player.id, "reward", next.kind === "kovaaks" ? "Kovaaks concluído" : "Aquecimento concluído", `+${g.xp} XP · +${g.ap} AP. Recompensa entregue.`),
      );
      return { daily: next, completedNow: true, grant: g };
    });
  }

  async toggleDailyAlt(dailyId: string, itemId: string): Promise<DailyQuest> {
    return this.deps.store.transaction(async (uow) => {
      const next = toggleAlt(await this.mustDaily(uow, dailyId), itemId, this.now());
      await uow.dailies.update(next);
      return next;
    });
  }

  /** "Estou doente / com dor". Sem penalidade, sem recompensa, registrado. */
  async excuseDaily(dailyId: string, reason: string): Promise<DailyQuest> {
    return this.deps.store.transaction(async (uow) => {
      const d = await this.mustDaily(uow, dailyId);
      const next = excuseDaily(d, reason, this.now());
      await uow.dailies.update(next);
      // "Não consigo jogar hoje" no aquecimento vale também para o Kovaaks do mesmo dia.
      if (d.kind === "daily") {
        const k = await uow.dailies.getByDay(d.playerId, d.gameDay, "kovaaks");
        if (k && k.status === "active") await uow.dailies.update(excuseDaily(k, reason, this.now()));
      }
      await uow.notifications.insert(
        this.notification(d.playerId, "info", "Dia de recuperação registrado", `Motivo: ${next.excuseReason}. Sem penalidade. Descanse.`),
      );
      return next;
    });
  }

  /* ───────────── Reward Shop (Fase 5) ───────────── */

  /** Sem Penalty Zone desde a 0.3.0: a loja não trava mais por penalidade. */
  private async lockFor(_uow: UnitOfWork, _playerId: string, now: Date): Promise<ShopLock> {
    return shopLock([], now);
  }

  private apEvent(player: Player, type: "ap_spent" | "ap_granted", amount: number, sourceId: string, key: string, now: Date): ProgressionEvent {
    return {
      id: this.deps.ids.next(), playerId: player.id, type, amount, attribute: null,
      sourceType: "reward", sourceId, idempotencyKey: key,
      occurredAt: now.toISOString(), gameDay: this.gameDay(player), hlc: this.hlc.tick(now.getTime()),
      deviceId: this.deps.deviceId, ruleVersion: RULE_VERSION, reason: type === "ap_spent" ? "Compra na loja" : "Estorno de compra",
    };
  }

  async getShop(playerId: string): Promise<ShopView> {
    return this.deps.store.read(async (uow) => {
      const player = await this.mustPlayer(uow, playerId);
      const now = this.now();
      const balance = (await uow.progression.getState(playerId)).apBalance;
      const events = await uow.progression.listEvents(playerId);
      const economy = apEconomy(events, now, events[0]?.occurredAt ?? null);
      const categories = await uow.shop.categories();
      const byId = new Map(categories.map((c) => [c.id, c]));
      const lock = await this.lockFor(uow, playerId, now);
      const rewards = await uow.shop.listRewards(playerId, false);
      const items: ShopItem[] = [];
      for (const reward of rewards) {
        const check = checkPurchase(reward, {
          balance, rank: player.rank, lock, category: byId.get(reward.categoryId),
          lastPurchaseAt: await uow.shop.lastPurchaseAt(reward.id), now,
        });
        items.push({
          reward, check,
          daysToAfford: daysToAfford(reward.costAp, balance, economy.apPerDay),
          tooExpensive: tooExpensiveAlert(reward, economy.apPerDay),
        });
      }
      const transactions = (await uow.shop.listTransactions(playerId, 30)).map((t) => ({ ...t, status: effectiveStatus(t, now) }));
      return {
        balance, economy, lock, categories: categories.filter((c) => c.kind !== "essential"), items, transactions,
        inflation: inflationAlert(balance, economy.apPerWeek),
        suggested: {
          small: suggestedPrice("small", economy.apPerDay),
          mid: suggestedPrice("mid", economy.apPerDay),
          premium: suggestedPrice("premium", economy.apPerDay),
        },
      };
    });
  }

  async createReward(playerId: string, input: NewRewardInput): Promise<Reward> {
    return this.deps.store.transaction(async (uow) => {
      await this.mustPlayer(uow, playerId);
      const reward = createReward(input, await uow.shop.getCategory(input.categoryId), {
        id: this.deps.ids.next(), playerId, now: this.now(),
      });
      await uow.shop.insertReward(reward);
      return reward;
    });
  }

  /** Arquivar tira da loja sem apagar: o histórico de compras continua apontando para ela. */
  async archiveReward(rewardId: string): Promise<void> {
    await this.deps.store.transaction(async (uow) => {
      const r = await uow.shop.getReward(rewardId);
      if (!r) throw new DomainError("reward_not_found", "Recompensa não encontrada");
      await uow.shop.updateReward({ ...r, active: false, updatedAt: this.now().toISOString() });
    });
  }

  /**
   * Compra. `requestId` nasce na tela quando ele abre a confirmação: clicar
   * duas vezes manda o mesmo id e a segunda chamada devolve a mesma compra.
   */
  async purchaseReward(playerId: string, rewardId: string, requestId: string): Promise<PurchaseResult> {
    if (!requestId) throw new DomainError("request_id_required", "Compra sem identificador");
    return this.deps.store.transaction(async (uow) => {
      const key = purchaseKey(requestId);
      const existing = await uow.shop.getTransactionByKey(key);
      if (existing) return { status: "already_purchased", transaction: existing, balance: (await uow.progression.getState(playerId)).apBalance };

      const player = await this.mustPlayer(uow, playerId);
      const reward = await uow.shop.getReward(rewardId);
      if (!reward || reward.playerId !== playerId) throw new DomainError("reward_not_found", "Recompensa não encontrada");
      const now = this.now();
      const balance = (await uow.progression.getState(playerId)).apBalance;
      const check = checkPurchase(reward, {
        balance, rank: player.rank, lock: await this.lockFor(uow, playerId, now),
        category: (await uow.shop.getCategory(reward.categoryId)) ?? undefined,
        lastPurchaseAt: await uow.shop.lastPurchaseAt(reward.id), now,
      });
      if (!check.ok) throw new DomainError(check.blocks[0]!, check.message ?? "Compra recusada");

      const tx: RewardTransaction = {
        id: this.deps.ids.next(), playerId, rewardId, rewardName: reward.name, costAp: reward.costAp,
        idempotencyKey: key, status: "purchased", purchasedAt: now.toISOString(), redeemedAt: null,
        expiresAt: reward.validHours ? new Date(now.getTime() + reward.validHours * 3_600_000).toISOString() : null,
        refundedAt: null,
      };
      // Mesma transação: compra registrada, AP debitado no ledger e estoque baixado, ou nada.
      await uow.shop.insertTransaction(tx);
      await this.grant(uow, player, [this.apEvent(player, "ap_spent", reward.costAp, tx.id, key, now)], { convertTraining: false });
      if (reward.stock !== null) await uow.shop.updateReward({ ...reward, stock: reward.stock - 1, updatedAt: tx.purchasedAt });
      await uow.notifications.insert(
        this.notification(playerId, "reward", "Recompensa adquirida", `${reward.name} · -${reward.costAp} AP. Aproveite.`),
      );
      return { status: "purchased", transaction: tx, balance: balance - reward.costAp };
    });
  }

  /** Marca como usada. Recompensa de jogo não é usada com penalidade ativa. */
  async redeemPurchase(transactionId: string): Promise<RewardTransaction> {
    return this.deps.store.transaction(async (uow) => {
      const tx = await uow.shop.getTransaction(transactionId);
      if (!tx) throw new DomainError("transaction_not_found", "Compra não encontrada");
      const now = this.now();
      const status = effectiveStatus(tx, now);
      if (status === "redeemed") return tx;
      if (status !== "purchased") throw new DomainError("not_redeemable", status === "expired" ? "Essa compra venceu" : "Essa compra foi estornada");
      const reward = await uow.shop.getReward(tx.rewardId);
      const category = reward ? ((await uow.shop.getCategory(reward.categoryId)) ?? undefined) : undefined;
      const lock = await this.lockFor(uow, tx.playerId, now);
      if (reward && lock.gamingBlocked && isGamingReward(reward, category)) {
        throw new DomainError("penalty_gaming", lock.reason ?? "Penalidade ativa");
      }
      const done = { ...tx, status: "redeemed" as const, redeemedAt: now.toISOString() };
      await uow.shop.updateTransaction(done);
      return done;
    });
  }

  /** Desistir de uma compra ainda não usada: o AP volta pelo ledger, nada é apagado. */
  async refundPurchase(transactionId: string): Promise<RewardTransaction> {
    return this.deps.store.transaction(async (uow) => {
      const tx = await uow.shop.getTransaction(transactionId);
      if (!tx) throw new DomainError("transaction_not_found", "Compra não encontrada");
      const now = this.now();
      const status = effectiveStatus(tx, now);
      if (status === "refunded") return tx;
      if (status !== "purchased") throw new DomainError("not_refundable", status === "redeemed" ? "Compra já usada" : "Essa compra venceu");
      const player = await this.mustPlayer(uow, tx.playerId);
      const done = { ...tx, status: "refunded" as const, refundedAt: now.toISOString() };
      await uow.shop.updateTransaction(done);
      await this.grant(uow, player, [this.apEvent(player, "ap_granted", tx.costAp, tx.id, refundKey(tx.id), now)], { convertTraining: false });
      const reward = await uow.shop.getReward(tx.rewardId);
      if (reward && reward.stock !== null) await uow.shop.updateReward({ ...reward, stock: reward.stock + 1, updatedAt: done.refundedAt });
      return done;
    });
  }

  async getDashboard(playerId: string): Promise<Dashboard> {
    return this.deps.store.read(async (uow) => {
      const player = await this.mustPlayer(uow, playerId);
      const progression = await uow.progression.getState(playerId);
      const level = levelFromTotalXp(progression.totalXp);
      const open = (await uow.quests.listByStatus(playerId, ["in_progress", "available"], 200)).filter((q) => q.origin !== "system");
      const nextQuest = selectNextQuest(open);
      const ordered = nextQuest ? [nextQuest, ...open.filter((q) => q.id !== nextQuest.id)] : open;
      const gameDay = this.gameDay(player);
      const week = weekStartOf(gameDay);
      const specials = await uow.quests.listByCategoryPrefix(playerId, "special:");
      const matches = await uow.matches.list(playerId, 50);
      const events = await uow.progression.listEvents(playerId);
      const unlocked = new Map((await uow.achievements.list(playerId)).map((a) => [a.code, a.at]));
      const integ = await this.integrationOf(uow, playerId);
      const status = rankStatus(progression.stats, player.radiant);
      return {
        player,
        level,
        progression,
        nextQuest,
        nextAction: nextQuest ? nextStep(nextQuest) : null,
        openQuests: ordered.slice(0, DASHBOARD_QUEST_LIMIT),
        completedToday: await uow.quests.listCompletedOnDay(playerId, gameDay),
        gameDay,
        notifications: await uow.notifications.listRecent(playerId, 6),
        rank: status,
        trainingProgress: trainingProgress(progression.stats, progression.training, this.deps.training ?? DEFAULT_TRAINING),
        weekly: await uow.quests.listByCategoryPrefix(playerId, `weekly:${week}:`),
        special: specials.find((q) => q.status === "available" || q.status === "in_progress") ?? null,
        matchSummary: summarizeMatches(matches.slice(0, 20)),
        recentMatches: matches.slice(0, 10),
        progress: compareRecent(matches),
        rankHold: await this.rankHoldFor(uow, player, status.final),
        integration: { riotId: integ.riotId, region: integ.region, hasKey: integ.apiKey.length > 0, rankGate: integ.rankGate, lastImportAt: integ.lastImportAt },
        history: events
          .filter((e) => e.type === "attr_granted" || e.type === "train_granted" || (e.type === "train_spent" && e.sourceType === "system"))
          .slice(-HISTORY_LIMIT)
          .reverse()
          .map((e) => ({ id: e.id, at: e.occurredAt, type: e.type, attribute: e.attribute && isAttribute(e.attribute) ? e.attribute : null, amount: e.amount, source: e.sourceType, reason: e.reason })),
        rankChanges: await uow.rankChanges.list(playerId),
        achievements: ACHIEVEMENTS.map((a) => ({ code: a.code, title: a.title, description: a.description, xp: a.xp, ap: a.ap, unlockedAt: unlocked.get(a.code) ?? null })),
        training: {
          configured: player.trainingSetupAt !== null,
          daily: await uow.dailies.getByDay(playerId, gameDay, "daily"),
          kovaaks: await uow.dailies.getByDay(playerId, gameDay, "kovaaks"),
          levels: await uow.levels.getAll(playerId),
        },
        streaks: await this.streaksOf(uow, playerId, gameDay),
      };
    });
  }

  private async streaksOf(uow: UnitOfWork, playerId: string, today: string): Promise<Streaks> {
    const all = await uow.dailies.listBetween(playerId, "0000-01-01", today);
    return { warmup: streakView(all, "daily", today), kovaaks: streakView(all, "kovaaks", today) };
  }

  async rankHistory(playerId: string): Promise<RankChange[]> {
    return this.deps.store.read((uow) => uow.rankChanges.list(playerId));
  }

  /** Confere se o cache de progressão bate com o ledger. Usado em testes e no backup. */
  async verifyLedger(playerId: string): Promise<{ ok: boolean; cached: ProgressionState; recomputed: ProgressionState }> {
    return this.deps.store.read(async (uow) => {
      const cached = await uow.progression.getState(playerId);
      const events = await uow.progression.listEvents(playerId);
      const recomputed = project(events);
      return { ok: JSON.stringify(cached) === JSON.stringify(recomputed), cached, recomputed };
    });
  }

  private async mustGet(uow: UnitOfWork, id: string): Promise<Quest> {
    const q = await uow.quests.get(id);
    if (!q) throw new DomainError("quest_not_found", "Quest não encontrada");
    return q;
  }

  private async mustPlayer(uow: UnitOfWork, id: string): Promise<Player> {
    const p = await uow.players.get(id);
    if (!p) throw new DomainError("player_not_found", "Jogador não encontrado");
    return p;
  }

  private async mustDaily(uow: UnitOfWork, id: string): Promise<DailyQuest> {
    const d = await uow.dailies.get(id);
    if (!d) throw new DomainError("daily_not_found", "Missão não encontrada");
    return d;
  }
}

export type { Rank };
