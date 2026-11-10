import {
  ATTRIBUTES,
  DomainError,
  emptyAttributes,
  type Attribute,
  type DailyTotals,
  type IntegrationSettings,
  type Player,
  type ProgressionEvent,
  type ProgressionState,
  type Quest,
  type QuestStatus,
  type Match,
  type Rank,
  type RankChange,
  type Store,
  type SystemNotification,
  type UnitOfWork,
} from "@hunter/core";
import type { SqlDriver } from "./driver.ts";
import { buildTrainingRepositories } from "./trainingRepositories.ts";
import { buildShopRepository } from "./shopRepository.ts";

type Row = Record<string, unknown>;
const s = (v: unknown) => v as string;
const sn = (v: unknown) => (v == null ? null : (v as string));
const n = (v: unknown) => Number(v);

function toPlayer(r: Row): Player {
  return {
    id: s(r.id),
    name: s(r.name),
    timeZone: s(r.time_zone),
    dayBoundaryMinutes: n(r.day_boundary_minutes),
    rank: s(r.rank) as Rank,
    createdAt: s(r.created_at),
    awakenedAt: sn(r.awakened_at),
    sleepMinutes: n(r.sleep_minutes),
    trainingSetupAt: sn(r.training_setup_at),
    radiant: n(r.radiant) === 1,
    valorantElo: s(r.valorant_elo ?? ""),
  };
}

function toEvent(r: Row): ProgressionEvent {
  return {
    id: s(r.id),
    playerId: s(r.player_id),
    type: s(r.type) as ProgressionEvent["type"],
    amount: n(r.amount),
    attribute: sn(r.attribute) as Attribute | null,
    sourceType: s(r.source_type) as ProgressionEvent["sourceType"],
    sourceId: s(r.source_id),
    idempotencyKey: s(r.idempotency_key),
    occurredAt: s(r.occurred_at),
    gameDay: s(r.game_day),
    hlc: s(r.hlc),
    deviceId: s(r.device_id),
    ruleVersion: n(r.rule_version),
    reason: sn(r.reason),
  };
}

const nn = (v: unknown) => (v == null ? null : Number(v));

function toMatch(r: Row): Match {
  return {
    id: s(r.id), playerId: s(r.player_id), externalId: sn(r.external_id), source: (sn(r.source) ?? "manual") as Match["source"], playedAt: s(r.played_at), mode: s(r.mode) as Match["mode"], map: s(r.map),
    agent: s(r.agent), result: s(r.result) as Match["result"], kills: n(r.kills), deaths: n(r.deaths), assists: n(r.assists),
    roundsWon: nn(r.rounds_won), roundsLost: nn(r.rounds_lost), acs: nn(r.acs), hsPct: nn(r.hs_pct), adr: nn(r.adr),
    firstBloods: nn(r.first_bloods), clutches: nn(r.clutches), notes: s(r.notes), createdAt: s(r.created_at),
  };
}

function toNotification(r: Row): SystemNotification {
  return {
    id: s(r.id),
    playerId: s(r.player_id),
    kind: s(r.kind) as SystemNotification["kind"],
    title: s(r.title),
    body: s(r.body),
    createdAt: s(r.created_at),
    readAt: sn(r.read_at),
  };
}

/** Implementação das portas do core sobre qualquer SqlDriver. */
export class SqliteStore implements Store {
  private readonly uow: UnitOfWork;

  constructor(private readonly db: SqlDriver) {
    this.uow = this.buildUnitOfWork();
  }

  transaction<T>(fn: (uow: UnitOfWork) => Promise<T>): Promise<T> {
    return this.db.transaction(() => fn(this.uow));
  }

  /** Leituras também passam pela fila para nunca enxergar uma transação pela metade. */
  read<T>(fn: (uow: UnitOfWork) => Promise<T>): Promise<T> {
    return this.db.transaction(() => fn(this.uow));
  }

  private async loadQuests(rows: Row[]): Promise<Quest[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => s(r.id));
    const steps = await this.db.all<Row>(
      `SELECT * FROM quest_steps WHERE quest_id IN (${ids.map(() => "?").join(",")}) ORDER BY ord`,
      ids,
    );
    return rows.map((r) => ({
      id: s(r.id),
      playerId: s(r.player_id),
      kind: s(r.kind) as Quest["kind"],
      title: s(r.title),
      description: s(r.description),
      category: s(r.category),
      attribute: s(r.attribute) as Attribute,
      secondaryAttribute: sn(r.secondary_attribute) as Attribute | null,
      difficulty: s(r.difficulty) as Quest["difficulty"],
      estMinutes: r.est_minutes == null ? null : n(r.est_minutes),
      dueAt: sn(r.due_at),
      priority: n(r.priority) as Quest["priority"],
      status: s(r.status) as QuestStatus,
      mandatory: n(r.mandatory) === 1,
      origin: s(r.origin) as Quest["origin"],
      createdAt: s(r.created_at),
      updatedAt: s(r.updated_at),
      startedAt: sn(r.started_at),
      completedAt: sn(r.completed_at),
      steps: steps
        .filter((st) => st.quest_id === r.id)
        .map((st) => ({ id: s(st.id), questId: s(st.quest_id), ord: n(st.ord), title: s(st.title), doneAt: sn(st.done_at) })),
    }));
  }

  private buildUnitOfWork(): UnitOfWork {
    const db = this.db;
    const self = this;

    const questValues = (q: Quest) => [
      q.kind, q.title, q.description, q.category, q.attribute, q.secondaryAttribute, q.difficulty, q.estMinutes,
      q.dueAt, q.priority, q.status, q.mandatory ? 1 : 0, q.origin, q.updatedAt, q.startedAt, q.completedAt,
    ];

    async function writeSteps(q: Quest) {
      for (const st of q.steps) {
        await db.run(
          `INSERT INTO quest_steps (id, quest_id, ord, title, done_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET title = excluded.title, done_at = excluded.done_at, ord = excluded.ord`,
          [st.id, q.id, st.ord, st.title, st.doneAt],
        );
      }
    }

    return {
      players: {
        async get(id) {
          const r = await db.get<Row>("SELECT * FROM player WHERE id = ?", [id]);
          return r ? toPlayer(r) : null;
        },
        async first() {
          const r = await db.get<Row>("SELECT * FROM player ORDER BY created_at LIMIT 1");
          return r ? toPlayer(r) : null;
        },
        async insert(p) {
          await db.run(
            `INSERT INTO player (id, name, time_zone, day_boundary_minutes, rank, created_at, awakened_at, sleep_minutes, training_setup_at, radiant, valorant_elo)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [p.id, p.name, p.timeZone, p.dayBoundaryMinutes, p.rank, p.createdAt, p.awakenedAt, p.sleepMinutes, p.trainingSetupAt, p.radiant ? 1 : 0, p.valorantElo],
          );
          await db.run("INSERT INTO player_progression (player_id, total_xp, ap_balance, updated_at) VALUES (?, 0, 0, ?)", [p.id, p.createdAt]);
          for (const a of ATTRIBUTES) await db.run("INSERT INTO player_stats (player_id, attribute, value) VALUES (?, ?, 0)", [p.id, a]);
        },
        async updateRank(id, rank) {
          await db.run("UPDATE player SET rank = ? WHERE id = ?", [rank, id]);
        },
        async updateTraining(id, sleepMinutes, setupAt) {
          await db.run("UPDATE player SET sleep_minutes = ?, training_setup_at = ? WHERE id = ?", [sleepMinutes, setupAt, id]);
        },
        async updateValorant(id, radiant, elo) {
          await db.run("UPDATE player SET radiant = ?, valorant_elo = ? WHERE id = ?", [radiant ? 1 : 0, elo, id]);
        },
      },

      ...buildTrainingRepositories(db),
      shop: buildShopRepository(db),

      quests: {
        async get(id) {
          const r = await db.get<Row>("SELECT * FROM quests WHERE id = ? AND deleted_at IS NULL", [id]);
          return r ? ((await self.loadQuests([r]))[0] ?? null) : null;
        },
        async insert(q) {
          await db.run(
            `INSERT INTO quests (kind, title, description, category, attribute, secondary_attribute, difficulty, est_minutes,
               due_at, priority, status, mandatory, origin, updated_at, started_at, completed_at, id, player_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [...questValues(q), q.id, q.playerId, q.createdAt],
          );
          await writeSteps(q);
        },
        async update(q) {
          const r = await db.run(
            `UPDATE quests SET kind = ?, title = ?, description = ?, category = ?, attribute = ?, secondary_attribute = ?,
               difficulty = ?, est_minutes = ?, due_at = ?, priority = ?, status = ?, mandatory = ?, origin = ?,
               updated_at = ?, started_at = ?, completed_at = ?
             WHERE id = ?`,
            [...questValues(q), q.id],
          );
          if (r.changes !== 1) throw new DomainError("quest_not_found", "Quest não encontrada para atualizar");
          await writeSteps(q);
        },
        async listByStatus(playerId, statuses, limit) {
          const rows = await db.all<Row>(
            `SELECT * FROM quests WHERE player_id = ? AND deleted_at IS NULL AND status IN (${statuses.map(() => "?").join(",")})
             ORDER BY created_at LIMIT ?`,
            [playerId, ...statuses, limit],
          );
          return self.loadQuests(rows);
        },
        async countCompleted(playerId) {
          const r = await db.get<{ c: number }>("SELECT COUNT(*) AS c FROM quests WHERE player_id = ? AND status = 'completed'", [playerId]);
          return n(r?.c ?? 0);
        },
        async listCompletedOnDay(playerId, gameDay) {
          const r = await db.get<{ c: number }>(
            `SELECT COUNT(DISTINCT source_id) AS c FROM progression_events
             WHERE player_id = ? AND game_day = ? AND type = 'xp_granted' AND source_type = 'quest'`,
            [playerId, gameDay],
          );
          return n(r?.c ?? 0);
        },
        async listByCategoryPrefix(playerId, prefix) {
          const rows = await db.all<Row>(
            "SELECT * FROM quests WHERE player_id = ? AND deleted_at IS NULL AND substr(category, 1, ?) = ? ORDER BY created_at, rowid",
            [playerId, prefix.length, prefix],
          );
          return self.loadQuests(rows);
        },
        async countCompletedByCategoryPrefix(playerId, prefix) {
          const r = await db.get<{ c: number }>(
            "SELECT COUNT(*) AS c FROM quests WHERE player_id = ? AND status = 'completed' AND substr(category, 1, ?) = ?",
            [playerId, prefix.length, prefix],
          );
          return n(r?.c ?? 0);
        },
      },

      matches: {
        async insert(m) {
          await db.run(
            `INSERT INTO matches (id, player_id, played_at, mode, map, agent, result, kills, deaths, assists, rounds_won, rounds_lost,
               acs, hs_pct, adr, first_bloods, clutches, notes, created_at, external_id, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [m.id, m.playerId, m.playedAt, m.mode, m.map, m.agent, m.result, m.kills, m.deaths, m.assists, m.roundsWon, m.roundsLost,
              m.acs, m.hsPct, m.adr, m.firstBloods, m.clutches, m.notes, m.createdAt, m.externalId, m.source],
          );
        },
        async list(playerId, limit) {
          return (await db.all<Row>("SELECT * FROM matches WHERE player_id = ? ORDER BY played_at DESC, id DESC LIMIT ?", [playerId, limit])).map(toMatch);
        },
        async count(playerId) {
          const r = await db.get<{ c: number }>("SELECT COUNT(*) AS c FROM matches WHERE player_id = ?", [playerId]);
          return n(r?.c ?? 0);
        },
        async existsExternal(playerId, externalId) {
          return (await db.get("SELECT 1 AS x FROM matches WHERE player_id = ? AND external_id = ?", [playerId, externalId])) != null;
        },
      },

      integration: {
        async get(playerId) {
          const r = await db.get<Row>("SELECT * FROM integration_settings WHERE player_id = ?", [playerId]);
          if (!r) return null;
          return {
            riotId: s(r.riot_id), region: s(r.region) as IntegrationSettings["region"], apiKey: s(r.api_key),
            rankGate: n(r.rank_gate) === 1, lastImportAt: sn(r.last_import_at),
          };
        },
        async save(playerId, x) {
          await db.run(
            `INSERT INTO integration_settings (player_id, riot_id, region, api_key, rank_gate, last_import_at) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(player_id) DO UPDATE SET riot_id = excluded.riot_id, region = excluded.region, api_key = excluded.api_key,
               rank_gate = excluded.rank_gate, last_import_at = excluded.last_import_at`,
            [playerId, x.riotId, x.region, x.apiKey, x.rankGate ? 1 : 0, x.lastImportAt],
          );
        },
      },

      achievements: {
        async list(playerId) {
          return (await db.all<Row>("SELECT * FROM achievements WHERE player_id = ? ORDER BY at", [playerId])).map((r) => ({
            id: s(r.id), playerId: s(r.player_id), code: s(r.code), at: s(r.at),
          }));
        },
        async insert(a) {
          await db.run("INSERT INTO achievements (id, player_id, code, at) VALUES (?, ?, ?, ?)", [a.id, a.playerId, a.code, a.at]);
        },
      },

      progression: {
        async appendEvents(events) {
          for (const e of events) {
            try {
              await db.run(
                `INSERT INTO progression_events (id, player_id, type, amount, attribute, source_type, source_id,
                   idempotency_key, occurred_at, game_day, hlc, device_id, rule_version, reason)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [e.id, e.playerId, e.type, e.amount, e.attribute, e.sourceType, e.sourceId, e.idempotencyKey,
                  e.occurredAt, e.gameDay, e.hlc, e.deviceId, e.ruleVersion, e.reason ?? null],
              );
            } catch (err) {
              if (String(err).includes("UNIQUE constraint failed: progression_events.idempotency_key")) {
                throw new DomainError("duplicate_event", `Evento já registrado: ${e.idempotencyKey}`);
              }
              throw err;
            }
          }
        },
        async listEvents(playerId) {
          return (await db.all<Row>("SELECT * FROM progression_events WHERE player_id = ? ORDER BY hlc", [playerId])).map(toEvent);
        },
        async dailyTotals(playerId, gameDay): Promise<DailyTotals> {
          const rows = await db.all<{ type: string; attribute: string | null; total: number }>(
            `SELECT type, attribute, SUM(amount) AS total FROM progression_events
             WHERE player_id = ? AND game_day = ?
               AND (type = 'xp_granted' OR (type = 'attr_granted' AND source_type = 'training'))
             GROUP BY type, attribute`,
            [playerId, gameDay],
          );
          const out: DailyTotals = { xp: 0, attrGains: {} };
          for (const r of rows) {
            if (r.type === "xp_granted") out.xp += n(r.total);
            else if (r.attribute) out.attrGains[r.attribute as Attribute] = n(r.total);
          }
          return out;
        },
        async activeDays(playerId) {
          const r = await db.get<{ c: number }>(
            "SELECT COUNT(DISTINCT game_day) AS c FROM progression_events WHERE player_id = ? AND source_type = 'quest'",
            [playerId],
          );
          return n(r?.c ?? 0);
        },
        async getState(playerId): Promise<ProgressionState> {
          const p = await db.get<Row>("SELECT * FROM player_progression WHERE player_id = ?", [playerId]);
          if (!p) throw new DomainError("player_not_found", "Progressão do jogador não encontrada");
          const stats = emptyAttributes();
          const training = emptyAttributes();
          for (const r of await db.all<Row>("SELECT attribute, value, train_pool FROM player_stats WHERE player_id = ?", [playerId])) {
            stats[s(r.attribute) as Attribute] = n(r.value);
            training[s(r.attribute) as Attribute] = n(r.train_pool);
          }
          return { totalXp: n(p.total_xp), apBalance: n(p.ap_balance), stats, training };
        },
        async saveState(playerId, st) {
          await db.run("UPDATE player_progression SET total_xp = ?, ap_balance = ?, updated_at = ? WHERE player_id = ?", [
            st.totalXp, st.apBalance, new Date().toISOString(), playerId,
          ]);
          for (const a of ATTRIBUTES) {
            await db.run("UPDATE player_stats SET value = ?, train_pool = ? WHERE player_id = ? AND attribute = ?", [st.stats[a], st.training[a], playerId, a]);
          }
        },
      },

      history: {
        async insert(h) {
          await db.run("INSERT INTO quest_history (id, quest_id, from_status, to_status, at, reason) VALUES (?, ?, ?, ?, ?, ?)", [
            h.id, h.questId, h.from, h.to, h.at, h.reason,
          ]);
        },
      },

      notifications: {
        async insert(x) {
          await db.run("INSERT INTO notifications (id, player_id, kind, title, body, created_at, read_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [
            x.id, x.playerId, x.kind, x.title, x.body, x.createdAt, x.readAt,
          ]);
        },
        async listRecent(playerId, limit) {
          return (await db.all<Row>("SELECT * FROM notifications WHERE player_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?", [playerId, limit])).map(toNotification);
        },
        async markRead(id, at) {
          await db.run("UPDATE notifications SET read_at = ? WHERE id = ? AND read_at IS NULL", [at, id]);
        },
      },

      rankChanges: {
        async insert(c: RankChange) {
          await db.run(
            `INSERT INTO rank_changes (id, player_id, from_rank, to_rank, calculated, average, radiant, reason, at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [c.id, c.playerId, c.fromRank, c.toRank, c.calculated, c.average, c.radiant ? 1 : 0, c.reason, c.at],
          );
        },
        async list(playerId) {
          return (await db.all<Row>("SELECT * FROM rank_changes WHERE player_id = ? ORDER BY at, id", [playerId])).map((r) => ({
            id: s(r.id),
            playerId: s(r.player_id),
            fromRank: s(r.from_rank) as Rank,
            toRank: s(r.to_rank) as Rank,
            calculated: s(r.calculated) as Rank,
            average: n(r.average),
            radiant: n(r.radiant) === 1,
            reason: s(r.reason),
            at: s(r.at),
          }));
        },
      },
    };
  }
}
