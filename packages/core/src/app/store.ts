import type { Attribute } from "../attributes.ts";
import type { ProgressionEvent } from "../progression/events.ts";
import type { ProgressionState } from "../progression/projection.ts";
import type { Rank } from "../progression/ranks.ts";
import type { Match } from "../matches/match.ts";
import type { HenrikRegion } from "../matches/henrik.ts";
import type { Quest, QuestStatus } from "../quests/quest.ts";
import type { DailyKind, DailyQuest, Levels, Penalty, WeekEvaluation } from "../daily/daily.ts";
import type { Reward, RewardCategory, RewardTransaction } from "../economy/shop.ts";

/**
 * Portas de persistência. O core define o contrato; `@hunter/db` implementa
 * com SQLite (Node nos testes, Tauri no desktop, Expo no Android).
 */

export interface Player {
  id: string;
  name: string;
  timeZone: string;
  /** Minutos após 00:00 em que o dia do jogo vira (horário de acordar). */
  dayBoundaryMinutes: number;
  rank: Rank;
  createdAt: string;
  awakenedAt: string | null;
  /** Minutos após 00:00 em que ele dorme. Prazo da Daily Quest. */
  sleepMinutes: number;
  /** Quando calibrou o Treinamento Hunter. Sem isso não há Daily Quest. */
  trainingSetupAt: string | null;
  /** Já é Radiant no Valorant? Sem isso o rank do System leva −1. */
  radiant: boolean;
  /** Elo atual no Valorant, só para exibir (ex.: "Imortal 1"). Não entra no cálculo. */
  valorantElo: string;
}

export interface DailyRepository {
  insert(d: DailyQuest): Promise<void>;
  update(d: DailyQuest): Promise<void>;
  get(id: string): Promise<DailyQuest | null>;
  getByDay(playerId: string, gameDay: string, kind: DailyKind): Promise<DailyQuest | null>;
  listActive(playerId: string): Promise<DailyQuest[]>;
  /** Último dia do jogo com missão deste tipo. */
  latestDay(playerId: string, kind: DailyKind): Promise<string | null>;
  listBetween(playerId: string, fromDay: string, toDay: string): Promise<DailyQuest[]>;
  /** Quantos itens com este código foram cumpridos (para liberar níveis do desafio social). */
  countDoneItems(playerId: string, code: string): Promise<number>;
  countCompleted(playerId: string): Promise<number>;
}

export interface LevelRepository {
  getAll(playerId: string): Promise<Levels>;
  setAll(playerId: string, levels: Levels, at: string): Promise<void>;
}

export interface PenaltyRepository {
  insert(p: Penalty): Promise<void>;
  update(p: Penalty): Promise<void>;
  get(id: string): Promise<Penalty | null>;
  active(playerId: string): Promise<Penalty | null>;
  countSince(playerId: string, sinceIso: string): Promise<number>;
  listSince(playerId: string, sinceIso: string): Promise<Penalty[]>;
}

export interface ShopRepository {
  categories(): Promise<RewardCategory[]>;
  getCategory(id: string): Promise<RewardCategory | null>;
  insertReward(r: Reward): Promise<void>;
  updateReward(r: Reward): Promise<void>;
  getReward(id: string): Promise<Reward | null>;
  listRewards(playerId: string, includeArchived: boolean): Promise<Reward[]>;
  /** Deve lançar DomainError("duplicate_event") se a chave de idempotência já existir. */
  insertTransaction(t: RewardTransaction): Promise<void>;
  updateTransaction(t: RewardTransaction): Promise<void>;
  getTransaction(id: string): Promise<RewardTransaction | null>;
  getTransactionByKey(key: string): Promise<RewardTransaction | null>;
  listTransactions(playerId: string, limit: number): Promise<RewardTransaction[]>;
  /** Última compra não estornada da recompensa (para a recarga). */
  lastPurchaseAt(rewardId: string): Promise<string | null>;
}

export interface WeeklyEvaluationRepository {
  exists(playerId: string, weekStart: string): Promise<boolean>;
  insert(e: { id: string; playerId: string; weekStart: string; evaluation: WeekEvaluation; levelsBefore: Levels; levelsAfter: Levels; at: string }): Promise<void>;
}

export interface SystemNotification {
  id: string;
  playerId: string;
  kind: "info" | "level_up" | "rank_up" | "reward" | "warning";
  title: string;
  body: string;
  createdAt: string;
  readAt: string | null;
}

/** Toda mudança de rank fica registrada com a conta que gerou ela. */
export interface RankChange {
  id: string;
  playerId: string;
  fromRank: Rank;
  toRank: Rank;
  calculated: Rank;
  average: number;
  radiant: boolean;
  reason: string;
  at: string;
}

export interface DailyTotals {
  xp: number;
  /** +1 de atributo vindos de treino hoje (a linha de base não conta). */
  attrGains: Partial<Record<Attribute, number>>;
}

export interface IntegrationSettings {
  /** Riot ID "Nick#TAG". */
  riotId: string;
  region: HenrikRegion;
  /** Chave da HenrikDev API. Fica só no banco deste PC. */
  apiKey: string;
  /** Rank só sobe por evolução se as partidas recentes não pioraram. */
  rankGate: boolean;
  lastImportAt: string | null;
}

export interface IntegrationRepository {
  get(playerId: string): Promise<IntegrationSettings | null>;
  save(playerId: string, s: IntegrationSettings): Promise<void>;
}

export interface MatchRepository {
  insert(m: Match): Promise<void>;
  existsExternal(playerId: string, externalId: string): Promise<boolean>;
  list(playerId: string, limit: number): Promise<Match[]>;
  count(playerId: string): Promise<number>;
}

export interface AchievementRecord {
  id: string;
  playerId: string;
  code: string;
  at: string;
}

export interface AchievementRepository {
  list(playerId: string): Promise<AchievementRecord[]>;
  insert(a: AchievementRecord): Promise<void>;
}

export interface PlayerRepository {
  get(id: string): Promise<Player | null>;
  first(): Promise<Player | null>;
  insert(p: Player): Promise<void>;
  updateRank(id: string, rank: Rank): Promise<void>;
  updateTraining(id: string, sleepMinutes: number, trainingSetupAt: string): Promise<void>;
  updateValorant(id: string, radiant: boolean, valorantElo: string): Promise<void>;
}

export interface QuestRepository {
  get(id: string): Promise<Quest | null>;
  insert(q: Quest): Promise<void>;
  /** Grava quest e etapas. */
  update(q: Quest): Promise<void>;
  listByStatus(playerId: string, statuses: QuestStatus[], limit: number): Promise<Quest[]>;
  countCompleted(playerId: string): Promise<number>;
  listCompletedOnDay(playerId: string, gameDay: string): Promise<number>;
  /** Quests do System cuja categoria começa com o prefixo (ex.: "weekly:2026-11-09"). */
  listByCategoryPrefix(playerId: string, prefix: string): Promise<Quest[]>;
  countCompletedByCategoryPrefix(playerId: string, prefix: string): Promise<number>;
}

export interface ProgressionRepository {
  /** Deve lançar DomainError("duplicate_event") se uma chave de idempotência já existir. */
  appendEvents(events: ProgressionEvent[]): Promise<void>;
  listEvents(playerId: string): Promise<ProgressionEvent[]>;
  dailyTotals(playerId: string, gameDay: string): Promise<DailyTotals>;
  activeDays(playerId: string): Promise<number>;
  getState(playerId: string): Promise<ProgressionState>;
  saveState(playerId: string, s: ProgressionState): Promise<void>;
}

export interface QuestHistoryRepository {
  insert(h: { id: string; questId: string; from: QuestStatus | null; to: QuestStatus; at: string; reason: string | null }): Promise<void>;
}

export interface NotificationRepository {
  insert(n: SystemNotification): Promise<void>;
  listRecent(playerId: string, limit: number): Promise<SystemNotification[]>;
  markRead(id: string, at: string): Promise<void>;
}

export interface RankChangeRepository {
  insert(c: RankChange): Promise<void>;
  list(playerId: string): Promise<RankChange[]>;
}

export interface UnitOfWork {
  players: PlayerRepository;
  quests: QuestRepository;
  progression: ProgressionRepository;
  history: QuestHistoryRepository;
  notifications: NotificationRepository;
  rankChanges: RankChangeRepository;
  matches: MatchRepository;
  integration: IntegrationRepository;
  achievements: AchievementRepository;
  dailies: DailyRepository;
  levels: LevelRepository;
  penalties: PenaltyRepository;
  weeklyEvaluations: WeeklyEvaluationRepository;
  shop: ShopRepository;
}

export interface Store {
  /** Tudo dentro de `fn` é gravado junto ou nada é gravado. */
  transaction<T>(fn: (uow: UnitOfWork) => Promise<T>): Promise<T>;
  /** Leitura sem transação de escrita. */
  read<T>(fn: (uow: UnitOfWork) => Promise<T>): Promise<T>;
}
