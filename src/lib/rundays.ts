// Runs added to the plan, deleted from it, or edited step by step (editworkout.ts). plan.json stays as
// written: this is the first layer over it, so an added or edited run can then be changed and moved like any
// other (changes.ts, moves.ts), whose rows are keyed by the same planned date. A run here is either `added`
// (the plan has none like it) or `edited` (the plan's own, changed). Server-only for the database parts.

import { dbPath, readTable, writeTable } from "./activities";
import type { Plan, Run, RunType } from "./plan";
import { TABLES } from "./scope";
import { addDays } from "./week";

/** The kinds of run that can be added. The others need blocks, or a race. */
export const ADD_TYPES = ["easy", "long", "tempo", "recovery"] as const satisfies readonly RunType[];
export type AddType = (typeof ADD_TYPES)[number];

/** Planned date → the run added there, the plan's own as edited, or null for the plan's own deleted. */
export type RunDays = Record<string, Run | null>;

/**
 * The plan with each day's run replaced by the added or edited one, or by none. An edited run keeps the plan's
 * distance as its `planned_distance_m`, and is ignored where the plan has no run to edit. Apply before
 * withChanges and withMoves. A day outside the plan is ignored.
 */
export function withRunDays(plan: Plan, days: RunDays): Plan {
  if (Object.keys(days).length === 0) return plan;
  return {
    ...plan,
    weeks: plan.weeks.map((week) => {
      const end = addDays(week.start, 6);
      const added = Object.entries(days).flatMap(([date, run]) => (run && !run.edited && week.start <= date && date <= end ? [run] : []));
      const own = week.sessions.flatMap((s) => {
        const day = s.kind === "run" ? days[s.date] : undefined;
        if (s.kind !== "run" || day === undefined) return [s];
        if (!day?.edited) return [];
        // A second run that day isn't the one edited.
        if (s !== week.sessions.find((x) => x.kind === "run" && x.date === s.date)) return [s];
        return [{ ...day, ...(day.distance_m !== s.distance_m && { planned_distance_m: s.planned_distance_m ?? s.distance_m }) }];
      });
      return { ...week, sessions: [...added, ...own].sort((a, b) => a.date.localeCompare(b.date)) };
    }),
  };
}

/**
 * A `type` run for `date`, like the plan's latest one of that type by then (or its first, or an easy run when it
 * has none): the same zone and pace, and its length unless `distance_m` gives one.
 */
export function newRun(plan: Plan, type: AddType, date: string, distance_m?: number): Run {
  const runs = plan.weeks.flatMap((w) => w.sessions).filter((s): s is Run => s.kind === "run");
  const like = (t: RunType) => runs.findLast((r) => r.type === t && r.date <= date) ?? runs.find((r) => r.type === t);
  const model: Run = like(type) ?? like("easy") ?? { date, kind: "run", type, distance_m: 5000 };
  const metres = distance_m ?? model.distance_m;
  return {
    date,
    kind: "run",
    type,
    distance_m: metres,
    // Only a run with a time goes by time (statusOf), so one like a distance run stays a distance run.
    ...(model.duration_s !== undefined && { duration_s: Math.round((model.duration_s * metres) / model.distance_m) }),
    ...(model.pace_s_per_km !== undefined && { pace_s_per_km: model.pace_s_per_km }),
    ...(model.zone !== undefined && { zone: model.zone }),
    added: true,
  };
}

/** Every day the user added a run to, edited one on or deleted one from. A missing file or table means none. */
export function savedRunDays(userId: string, file = dbPath()): RunDays {
  return readTable(
    "run_days",
    {},
    (db) => {
      const rows = db.prepare("SELECT date, run FROM run_days WHERE user_id = ?").all(userId) as { date: string; run: string | null }[];
      return Object.fromEntries(rows.map((r) => [r.date, r.run === null ? null : (JSON.parse(r.run) as Run)]));
    },
    file,
  );
}

/**
 * Saves the run planned on `date`: an added one, null for the plan's deleted, or undefined for the plan as
 * written. The old run's move, changed distance and picked shoes go with it, and `moves` are saved after, all or nothing.
 */
export function saveRunDay(
  userId: string,
  date: string,
  run: Run | null | undefined,
  moves: (readonly [from: string, to: string])[] = [],
  file = dbPath(),
): void {
  writeTable(
    [TABLES.run_days, TABLES.moves, TABLES.changes, TABLES.run_shoes].join(";\n"),
    (db) => {
      const now = new Date().toISOString();
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("DELETE FROM run_days WHERE user_id = ? AND date = ?").run(userId, date);
        db.prepare("DELETE FROM moves WHERE user_id = ? AND from_date = ?").run(userId, date);
        db.prepare("DELETE FROM changes WHERE user_id = ? AND planned_date = ?").run(userId, date);
        db.prepare("DELETE FROM run_shoes WHERE user_id = ? AND date = ? AND planned = 1").run(userId, date);
        if (run !== undefined) {
          db.prepare("INSERT INTO run_days (user_id, date, run, saved_at) VALUES (?, ?, ?, ?)").run(userId, date, run && JSON.stringify(run), now);
        }
        for (const [from, to] of moves) {
          db.prepare("INSERT OR REPLACE INTO moves (user_id, from_date, to_date, saved_at) VALUES (?, ?, ?, ?)").run(userId, from, to, now);
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    file,
  );
}

/**
 * Saves edited runs, each by its planned date, all or nothing. The day a run was moved to and its picked shoes
 * stay with it; a distance changed on its own goes, as the edit has its own.
 */
export function saveEdits(userId: string, runs: Run[], file = dbPath()): void {
  writeTable(
    [TABLES.run_days, TABLES.changes].join(";\n"),
    (db) => {
      const now = new Date().toISOString();
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const run of runs) {
          db.prepare("DELETE FROM changes WHERE user_id = ? AND planned_date = ?").run(userId, run.date);
          db.prepare("INSERT OR REPLACE INTO run_days (user_id, date, run, saved_at) VALUES (?, ?, ?, ?)").run(userId, run.date, JSON.stringify(run), now);
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    file,
  );
}

/** Puts the run planned on `date` back to the plan's: its edit and its changed distance go, its move and shoes stay. An added run only loses the changed distance. */
export function resetRunDay(userId: string, date: string, file = dbPath()): void {
  const edited = savedRunDays(userId, file)[date]?.edited;
  writeTable(
    [TABLES.run_days, TABLES.changes].join(";\n"),
    (db) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("DELETE FROM changes WHERE user_id = ? AND planned_date = ?").run(userId, date);
        if (edited) db.prepare("DELETE FROM run_days WHERE user_id = ? AND date = ?").run(userId, date);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    file,
  );
}
