import type {
  DailyQuest,
  DailyRepository,
  LevelRepository,
  Levels,
  Penalty,
  PenaltyRepository,
  WeeklyEvaluationRepository,
} from "@hunter/core";
import type { SqlDriver } from "./driver.ts";

type Row = Record<string, unknown>;
const s = (v: unknown) => v as string;
const sn = (v: unknown) => (v == null ? null : (v as string));
const n = (v: unknown) => Number(v);

function toDaily(r: Row): DailyQuest {
  return {
    id: s(r.id),
    playerId: s(r.player_id),
    gameDay: s(r.game_day),
    kind: s(r.kind) as DailyQuest["kind"],
    title: s(r.title),
    status: s(r.status) as DailyQuest["status"],
    penalizable: n(r.penalizable) === 1,
    sequential: n(r.sequential) === 1,
    deadlineAt: s(r.deadline_at),
    unlockAt: sn(r.unlock_at),
    items: JSON.parse(s(r.items_json)),
    createdAt: s(r.created_at),
    updatedAt: s(r.updated_at),
    completedAt: sn(r.completed_at),
    excuseReason: sn(r.excuse_reason),
    penaltyId: sn(r.penalty_id),
  };
}

function toPenalty(r: Row): Penalty {
  return {
    id: s(r.id),
    playerId: s(r.player_id),
    level: n(r.level) as Penalty["level"],
    reason: s(r.reason),
    sourceDailyId: s(r.source_daily_id),
    startedAt: s(r.started_at),
    blockEndsAt: s(r.block_ends_at),
    status: s(r.status) as Penalty["status"],
    resolvedAt: sn(r.resolved_at),
    penaltyQuestId: sn(r.penalty_quest_id),
    apLost: n(r.ap_lost),
  };
}

export function buildTrainingRepositories(db: SqlDriver): {
  dailies: DailyRepository;
  levels: LevelRepository;
  penalties: PenaltyRepository;
  weeklyEvaluations: WeeklyEvaluationRepository;
} {
  return {
    dailies: {
      async insert(d) {
        await db.run(
          `INSERT INTO daily_quests (id, player_id, game_day, kind, title, status, penalizable, deadline_at, items_json,
             created_at, updated_at, completed_at, excuse_reason, penalty_id, sequential, unlock_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [d.id, d.playerId, d.gameDay, d.kind, d.title, d.status, d.penalizable ? 1 : 0, d.deadlineAt,
            JSON.stringify(d.items), d.createdAt, d.updatedAt, d.completedAt, d.excuseReason, d.penaltyId, d.sequential ? 1 : 0, d.unlockAt],
        );
      },
      async update(d) {
        await db.run(
          `UPDATE daily_quests SET status = ?, items_json = ?, updated_at = ?, completed_at = ?, excuse_reason = ?, deadline_at = ? WHERE id = ?`,
          [d.status, JSON.stringify(d.items), d.updatedAt, d.completedAt, d.excuseReason, d.deadlineAt, d.id],
        );
      },
      async get(id) {
        const r = await db.get<Row>("SELECT * FROM daily_quests WHERE id = ?", [id]);
        return r ? toDaily(r) : null;
      },
      async getByDay(playerId, gameDay, kind) {
        const r = await db.get<Row>("SELECT * FROM daily_quests WHERE player_id = ? AND game_day = ? AND kind = ?", [playerId, gameDay, kind]);
        return r ? toDaily(r) : null;
      },
      async listActive(playerId) {
        return (await db.all<Row>("SELECT * FROM daily_quests WHERE player_id = ? AND status = 'active' ORDER BY game_day", [playerId])).map(toDaily);
      },
      async latestDay(playerId, kind) {
        const r = await db.get<{ d: string | null }>("SELECT MAX(game_day) AS d FROM daily_quests WHERE player_id = ? AND kind = ?", [playerId, kind]);
        return r?.d ?? null;
      },
      async listBetween(playerId, fromDay, toDay) {
        return (
          await db.all<Row>("SELECT * FROM daily_quests WHERE player_id = ? AND game_day BETWEEN ? AND ? ORDER BY game_day, kind", [playerId, fromDay, toDay])
        ).map(toDaily);
      },
      async countDoneItems(playerId, code) {
        // Feito em TypeScript para não depender da extensão JSON1 em todos os drivers.
        const rows = await db.all<Row>("SELECT items_json FROM daily_quests WHERE player_id = ? AND items_json LIKE ?", [playerId, `%"${code}"%`]);
        let count = 0;
        for (const r of rows) {
          for (const i of JSON.parse(s(r.items_json)) as DailyQuest["items"]) {
            const target = i.usingAlt && i.alt ? i.alt.target : i.target;
            const c = i.usingAlt && i.alt ? i.alt.code : i.code;
            if (c === code && i.progress >= target) count++;
          }
        }
        return count;
      },
      async countCompleted(playerId) {
        const r = await db.get<{ c: number }>("SELECT COUNT(*) AS c FROM daily_quests WHERE player_id = ? AND kind = 'daily' AND status = 'completed'", [playerId]);
        return n(r?.c ?? 0);
      },
    },

    levels: {
      async getAll(playerId) {
        const out: Levels = {};
        for (const r of await db.all<Row>("SELECT code, target FROM activity_levels WHERE player_id = ?", [playerId])) out[s(r.code)] = n(r.target);
        return out;
      },
      async setAll(playerId, levels, at) {
        for (const [code, target] of Object.entries(levels)) {
          await db.run(
            `INSERT INTO activity_levels (player_id, code, target, updated_at) VALUES (?, ?, ?, ?)
             ON CONFLICT(player_id, code) DO UPDATE SET target = excluded.target, updated_at = excluded.updated_at`,
            [playerId, code, target, at],
          );
        }
      },
    },

    penalties: {
      async insert(p) {
        await db.run(
          `INSERT INTO penalties (id, player_id, level, reason, source_daily_id, started_at, block_ends_at, status, resolved_at, penalty_quest_id, ap_lost)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [p.id, p.playerId, p.level, p.reason, p.sourceDailyId, p.startedAt, p.blockEndsAt, p.status, p.resolvedAt, p.penaltyQuestId, p.apLost],
        );
      },
      async update(p) {
        await db.run("UPDATE penalties SET status = ?, resolved_at = ? WHERE id = ?", [p.status, p.resolvedAt, p.id]);
      },
      async get(id) {
        const r = await db.get<Row>("SELECT * FROM penalties WHERE id = ?", [id]);
        return r ? toPenalty(r) : null;
      },
      async active(playerId) {
        const r = await db.get<Row>("SELECT * FROM penalties WHERE player_id = ? AND status = 'active'", [playerId]);
        return r ? toPenalty(r) : null;
      },
      async countSince(playerId, sinceIso) {
        const r = await db.get<{ c: number }>("SELECT COUNT(*) AS c FROM penalties WHERE player_id = ? AND started_at >= ?", [playerId, sinceIso]);
        return n(r?.c ?? 0);
      },
      async listSince(playerId, sinceIso) {
        const rows = await db.all<Row>("SELECT * FROM penalties WHERE player_id = ? AND started_at >= ? ORDER BY started_at", [playerId, sinceIso]);
        return rows.map(toPenalty);
      },
    },

    weeklyEvaluations: {
      async exists(playerId, weekStart) {
        return !!(await db.get("SELECT 1 FROM weekly_evaluations WHERE player_id = ? AND week_start = ?", [playerId, weekStart]));
      },
      async insert(e) {
        await db.run(
          `INSERT INTO weekly_evaluations (id, player_id, week_start, completed, excused, failed, verdict, levels_before_json, levels_after_json, at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [e.id, e.playerId, e.weekStart, e.evaluation.completed, e.evaluation.excused, e.evaluation.failed, e.evaluation.verdict,
            JSON.stringify(e.levelsBefore), JSON.stringify(e.levelsAfter), e.at],
        );
      },
    },
  };
}
