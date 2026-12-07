// Runs moved to another day of their week, saved from the run detail screen. plan.json stays as
// written; pages read the plan through withMoves. Server-only for the database parts.

import { activitiesBetween, dbPath, readTable, writeTable, type Activity } from "./activities";
import { savedChanges, withChanges } from "./changes";
import { isDay, runOn, sessionsOn, type Plan, type Run } from "./plan";
import { getPlan, NO_PLAN } from "./plans";
import { TABLES } from "./scope";
import { addDays, isRun, weekBounds } from "./week";

/** Why a run that autoMoves placed can't be moved by hand. */
export const LINED_UP = "Cadent placed that run from what Garmin recorded, so it moves on its own.";

/** Planned date → the day the run now happens on. Keyed by the plan's date, so moving twice replaces the move. */
export type Moves = Record<string, string>;

/**
 * The plan with each moved run on its new day, carrying its `planned_date` (and `lined_up` for autoMoves).
 * Lifts stay where the plan put them. A move left over from an older plan.json is ignored when it leaves
 * the run's week or lands on a day that already has a run.
 */
export function withMoves(plan: Plan, moves: Moves, linedUp = false): Plan {
  if (Object.keys(moves).length === 0) return plan;
  return {
    ...plan,
    weeks: plan.weeks.map((week) => {
      const end = addDays(week.start, 6);
      const runs = week.sessions.filter((s) => s.kind === "run");
      const taken = new Set(runs.map((r) => r.date));
      const applied = new Map<string, string>();
      for (const { date } of runs) {
        const to = moves[date];
        if (!to || to < week.start || to > end || taken.has(to)) continue;
        taken.delete(date);
        taken.add(to);
        applied.set(date, to);
      }
      return {
        ...week,
        sessions: week.sessions
          .map((s) =>
            s.kind === "run" && applied.has(s.date)
              ? { ...s, date: applied.get(s.date)!, planned_date: s.planned_date ?? s.date, ...(linedUp && { lined_up: true }) }
              : s,
          )
          .sort((a, b) => a.date.localeCompare(b.date)),
      };
    }),
  };
}

/**
 * Moves that line the plan up with what was run, keyed by each run's current day. The plan numbers runs in
 * the order you do them, so a day with a recorded run keeps the run planned on it, or else takes the
 * earliest run of its week not yet done. In the week holding `today`, a run still not done from an earlier
 * day rolls forward, in order, to the next free day from today. Weeks after today are left as planned.
 */
export function autoMoves(plan: Plan, activities: Activity[], today: string): Moves {
  const moves: Moves = {};
  for (const week of plan.weeks) {
    if (week.start > today) break;
    const end = addDays(week.start, 6);
    const ran = [...new Set(activities.filter((a) => isRun(a) && week.start <= a.date && a.date <= end).map((a) => a.date))].sort();
    const runs = week.sessions.filter((s): s is Run => s.kind === "run");
    const todo = runs.filter((r) => !ran.includes(r.date));
    for (const day of ran) {
      if (runs.some((r) => r.date === day)) continue;
      const run = todo.shift();
      if (run) moves[run.date] = day;
    }
    if (today > end) continue;
    const free = Array.from({ length: 7 }, (_, i) => addDays(week.start, i)).filter(
      (d) => d >= today && !ran.includes(d) && !todo.some((r) => r.date === d),
    );
    for (const run of todo.filter((r) => r.date < today)) {
      const day = free.shift();
      if (day) moves[run.date] = day;
    }
  }
  return moves;
}

const hasRun = (plan: Plan, day: string) => sessionsOn(plan, day).some((s) => s.kind === "run");

/**
 * Why the run now on `from` can't move to `to`, or undefined when it can. `moved` is the plan with
 * moves applied: the target must be another day of the same week with no run on it.
 */
export function moveError(moved: Plan, from: string, to: string): string | undefined {
  const week = weekBounds(moved, from);
  if (!hasRun(moved, from)) return "There's no run on that day to move.";
  if (!isDay(to) || !week || to < week.start || to > week.end || to === from) return "Pick another day this week.";
  if (hasRun(moved, to)) return "That day already has a run.";
}

/** The days of its week the run now on `from` can move to, by moveError's rules. */
export function moveTargets(moved: Plan, from: string): string[] {
  const week = weekBounds(moved, from);
  if (!week) return [];
  return Array.from({ length: 7 }, (_, i) => addDays(week.start, i)).filter((to) => !moveError(moved, from, to));
}

/** Gentle notes on the run's week as it now stands, from the plan's rest-day rules. */
export function moveWarnings(moved: Plan, day: string): string[] {
  const week = weekBounds(moved, day);
  if (!week) return [];
  const days = Array.from({ length: 7 }, (_, i) => addDays(week.start, i));
  const warnings: string[] = [];
  if (days.every((d) => sessionsOn(moved, d).length > 0)) {
    warnings.push("No full rest day this week. Keep one day free of running and lifting.");
  }
  const longRun = days
    .flatMap((d) => sessionsOn(moved, d))
    .find((s): s is Run => s.kind === "run" && s.type === "long");
  if (longRun && sessionsOn(moved, addDays(longRun.date, -1)).some((s) => s.kind === "lift" && /^full[- ]body/i.test(s.name))) {
    warnings.push("The long run is the day after a full-body lift. The plan keeps those apart.");
  }
  return warnings;
}

/**
 * The user's plan with their saved changes and moves applied: what the pages show. Given `today`, runs are
 * also lined up with what Garmin recorded (autoMoves). Undefined before they've imported a plan; a database
 * error reading moves or runs shows the plan as written.
 */
export function currentPlan(userId: string, today?: string, file = dbPath()): Plan | undefined {
  const written = getPlan(userId, file);
  if (!written) return undefined;
  try {
    const moved = withMoves(withChanges(written, savedChanges(userId, file)), savedMoves(userId, file));
    if (today === undefined) return moved;
    return withMoves(moved, autoMoves(moved, activitiesBetween(userId, moved.weeks[0].start, today, file), today), true);
  } catch (error) {
    console.error("Couldn't read moved runs", error);
    return written;
  }
}

/** What a move did: why it couldn't happen, or the week's rest-day notes as it now stands. */
export type MoveResult = { error: string } | { warnings: string[] };

/** Moves the run now on `from` to `to` if moveError allows it. The days come from the client, so they're checked here. */
export function tryMove(userId: string, from: string, to: string, file = dbPath()): MoveResult {
  const written = getPlan(userId, file);
  if (!written) return { error: NO_PLAN };
  // savedMoves, not currentPlan: a read error should fail the move, not check it against the plan as written.
  const moves = savedMoves(userId, file);
  const moved = withMoves(written, moves);
  const error = moveError(moved, from, to);
  if (error) return { error };
  const run = runOn(moved, from);
  // Keyed by the plan's date, so a second move replaces the first and moving back deletes it.
  const planned = run?.planned_date ?? from;
  saveMove(userId, planned, to, file);
  // A move back onto the planned day is ignored by withMoves, the same as the deleted row.
  return { warnings: moveWarnings(withMoves(written, { ...moves, [planned]: to }), to) };
}

/** Every move the user saved. A missing file or table means nothing has moved. */
export function savedMoves(userId: string, file = dbPath()): Moves {
  return readTable(
    "moves",
    {},
    (db) => {
      const rows = db.prepare("SELECT from_date, to_date FROM moves WHERE user_id = ?").all(userId) as {
        from_date: string;
        to_date: string;
      }[];
      return Object.fromEntries(rows.map((r) => [r.from_date, r.to_date]));
    },
    file,
  );
}

/** Saves a move, or with `to` equal to `from` puts the run back on its planned day. Creates the file and table on first use. */
export function saveMove(userId: string, from: string, to: string, file = dbPath()): void {
  writeTable(
    TABLES.moves,
    (db) => {
      if (to === from) {
        db.prepare("DELETE FROM moves WHERE user_id = ? AND from_date = ?").run(userId, from);
      } else {
        db.prepare(
          `INSERT INTO moves (user_id, from_date, to_date, saved_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, from_date) DO UPDATE SET to_date = excluded.to_date, saved_at = excluded.saved_at`,
        ).run(userId, from, to, new Date().toISOString());
      }
    },
    file,
  );
}
