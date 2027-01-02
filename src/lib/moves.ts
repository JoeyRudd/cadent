// Runs moved to another day of the plan, saved from the run detail screen or the Week page. plan.json stays as
// written; pages read the plan through withMoves. Server-only for the database parts.

import { activitiesBetween, dbPath, readTable, writeTable, type Activity } from "./activities";
import { savedChanges, withChanges } from "./changes";
import { dist, runLabel, type Prefs } from "./format";
import { autoLifts, savedLiftDays, withLifts } from "./lifts";
import { allSessions, isDay, runOn, type Plan, type Run } from "./plan";
import { getPlan, NO_PLAN } from "./plans";
import { LONG_AFTER_FULL_BODY, REST_DAY, validate } from "./rules";
import { savedRunDays, withRunDays } from "./rundays";
import { TABLES } from "./scope";
import { addDays, isRun, weekBounds } from "./week";

/** Why a run that autoMoves placed can't be moved by hand. */
export const LINED_UP = "Cadent placed that run from what Garmin recorded, so it moves on its own.";

/** Planned date → the day the run now happens on. Keyed by the plan's date, so moving twice replaces the move. */
export type Moves = Record<string, string>;

/**
 * The plan with each moved run on its new day, in that day's week, carrying its `planned_date` (and
 * `lined_up` for autoMoves). Lifts stay where the plan put them. Runs that stay put hold their days first,
 * so two runs moved onto each other's days swap; a move left over from an older plan.json is ignored
 * when it lands outside the plan's weeks or on a day still holding a run.
 */
export function withMoves(plan: Plan, moves: Moves, linedUp = false): Plan {
  if (Object.keys(moves).length === 0) return plan;
  const runs = allSessions(plan).filter((s): s is Run => s.kind === "run");
  const wants = (run: Run) => {
    const to = moves[run.date];
    return to !== undefined && to !== run.date && weekBounds(plan, to) !== undefined;
  };
  const taken = new Set(runs.filter((r) => !wants(r)).map((r) => r.date));
  const applied = new Map<Run, Run>();
  for (const run of runs.filter(wants)) {
    const to = moves[run.date];
    // Taken: the run stays where it is, so nothing later may land there either.
    if (taken.has(to)) {
      taken.add(run.date);
      continue;
    }
    taken.add(to);
    applied.set(run, { ...run, date: to, planned_date: run.planned_date ?? run.date, ...(linedUp && { lined_up: true }) });
  }
  return {
    ...plan,
    weeks: plan.weeks.map((week) => {
      const end = addDays(week.start, 6);
      const arriving = [...applied.values()].filter((r) => week.start <= r.date && r.date <= end);
      return {
        ...week,
        sessions: [...week.sessions.filter((s) => !(s.kind === "run" && applied.has(s))), ...arriving].sort((x, y) =>
          x.date.localeCompare(y.date),
        ),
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

const isRace = (plan: Plan, run: Run) => run.type === "race" && run.date === plan.race.date;

/**
 * Whether `run` can be moved by hand: not one Cadent lined up (it moves itself), not the race on race day,
 * and not a run already done (`recorded`), unless it was moved there and so can still go back.
 */
export function canMove(plan: Plan, run: Run, recorded: boolean): boolean {
  return !run.lined_up && !isRace(plan, run) && (!recorded || run.planned_date !== undefined);
}

/** Whether `run` can be deleted: not the race on race day, and not a run already done (`recorded`). */
export function canDelete(plan: Plan, run: Run, recorded: boolean): boolean {
  return !isRace(plan, run) && !recorded;
}

/**
 * Why the run now on `from` can't move to `to`, or undefined when it can. `moved` is the plan with moves
 * applied, `ran` the days Garmin recorded a run on. Any day of the plan will do; a run already on `to`
 * swaps onto `from`, so it too must be one that can move.
 */
export function moveError(moved: Plan, from: string, to: string, ran: ReadonlySet<string> = new Set()): string | undefined {
  const run = runOn(moved, from);
  if (!run) return "There's no run on that day to move.";
  if (!isDay(to) || to === from || !weekBounds(moved, to)) return "Pick another day in your plan.";
  const other = runOn(moved, to);
  for (const [r, day] of [[run, from], ...(other ? [[other, to] as const] : [])] as const) {
    if (isRace(moved, r)) return "The race stays on race day.";
    if (!canMove(moved, r, ran.has(day))) return r === run ? "That run is done, so it stays where you ran it." : "That day's run is done, so it can't swap.";
  }
}

/** A day the run can go to, for the move picker: blocked days say why in `blocked`. */
/** A day in the move picker: what the run on it is called ("Sub-threshold"), if any, and why it's blocked. */
export type MoveDay = { date: string; run?: string; blocked?: string };

/**
 * The run's week and the weeks either side, as the move picker shows them: each day with the run on it,
 * if any (that run would swap), and why it's blocked. `ran` holds the days Garmin recorded a run on.
 */
export function moveChoices(moved: Plan, from: string, ran: ReadonlySet<string>): { start: string; days: MoveDay[] }[] {
  const i = moved.weeks.findIndex((w) => w.start === weekBounds(moved, from)?.start);
  if (i < 0) return [];
  return moved.weeks.slice(Math.max(0, i - 1), i + 2).map((week) => ({
    start: week.start,
    days: Array.from({ length: 7 }, (_, d) => {
      const date = addDays(week.start, d);
      if (date === from) return { date };
      const other = runOn(moved, date);
      const blocked = moveError(moved, from, date, ran);
      return { date, ...(other && { run: runLabel(other) }), ...(blocked && { blocked }) };
    }),
  }));
}

const REST_RULES = new Set([REST_DAY, LONG_AFTER_FULL_BODY]);

/** The rest-day findings for `day`'s week of the moved plan: gentle notes after a move or a lift day. */
export function moveWarnings(moved: Plan, day: string): string[] {
  const week = weekBounds(moved, day);
  if (!week) return [];
  // The week, plus the Sunday before for a full-body lift ahead of a Monday long run.
  const sessions = allSessions(moved).filter((s) => addDays(week.start, -1) <= s.date && s.date <= week.end);
  return validate(sessions, [])
    .filter((f) => REST_RULES.has(f.code) && week.start <= f.day)
    .map((f) => f.message);
}

/** moveWarnings as they would stand once the run on `from` is on `to`, swapped with a run already there: what the edit sheet shows before saving. */
export function warningsIfMoved(moved: Plan, from: string, to: string): string[] {
  return moveWarnings(withMoves(moved, { [from]: to, ...(runOn(moved, to) && { [to]: from }) }), to);
}

/** A day the run could go to: what's on it now in short ("70", "Race"), and what the safety rules would say about moving there. */
export type EditDay = MoveDay & { figure?: string; warnings: string[] };

/** The days the run on `date` can go to, for the run editor: its week and the weeks either side, leaving out weeks over before `first`. `ran` as in moveChoices. */
export function editDays(moved: Plan, date: string, ran: ReadonlySet<string>, first: string, prefs: Prefs): EditDay[] {
  return moveChoices(moved, date, ran)
    .filter((w) => addDays(w.start, 6) >= first)
    .flatMap((w) => w.days)
    .map((day) => {
      const on = runOn(moved, day.date);
      return {
        ...day,
        figure: on && (on.type === "race" ? "Race" : shortAmount(on, prefs)),
        warnings: day.date === date ? moveWarnings(moved, date) : day.blocked ? [] : warningsIfMoved(moved, date, day.date),
      };
    });
}

/** A run's amount as a bare number: "120" minutes, or "8.0" by distance. */
function shortAmount(run: Run, { measure, units }: Prefs): string {
  return measure === "time" && run.duration_s !== undefined ? String(Math.round(run.duration_s / 60)) : dist(run.distance_m, units);
}

/** The user's plan with the runs they added and deleted, and their saved changes, moves and lift days applied. Undefined before they've imported a plan; a database error throws. */
export function savedPlan(userId: string, file = dbPath()): Plan | undefined {
  const written = getPlan(userId, file);
  if (!written) return undefined;
  const edited = withChanges(withRunDays(written, savedRunDays(userId, file)), savedChanges(userId, file));
  return withLifts(withMoves(edited, savedMoves(userId, file)), savedLiftDays(userId, file));
}

/** moveWarnings for `day` once a change is saved. A read error gives no notes: the change is saved, so it mustn't fail. */
export function savedWarnings(userId: string, day: string, file = dbPath()): string[] {
  try {
    const plan = savedPlan(userId, file);
    return plan ? moveWarnings(plan, day) : [];
  } catch (error) {
    console.error("Couldn't read the plan for warnings", error);
    return [];
  }
}

/**
 * savedPlan, what the pages show. Given `today`, runs and lifts are also lined up with what Garmin
 * recorded (autoMoves, autoLifts). Undefined before they've imported a plan; a database error reading the saved layers or
 * runs shows the plan as written.
 */
export function currentPlan(userId: string, today?: string, file = dbPath()): Plan | undefined {
  const written = getPlan(userId, file);
  if (!written) return undefined;
  try {
    const moved = savedPlan(userId, file) ?? written;
    if (today === undefined) return moved;
    const activities = activitiesBetween(userId, moved.weeks[0].start, today, file);
    const lined = withMoves(moved, autoMoves(moved, activities, today), true);
    return withLifts(lined, autoLifts(lined, activities, today));
  } catch (error) {
    console.error("Couldn't read moved runs", error);
    return written;
  }
}

/** What a move did: why it couldn't happen, or the week's rest-day notes as it now stands. */
export type MoveResult = { error: string } | { warnings: string[] };

/**
 * Moves the run now on `from` to `to` if moveError allows it, swapping it with a run already on `to`. The
 * days come from the client, so they're checked here.
 */
export function tryMove(userId: string, from: string, to: string, file = dbPath()): MoveResult {
  // savedPlan, not currentPlan: a read error should fail the move, not check it against the plan as written.
  const moved = savedPlan(userId, file);
  if (!moved) return { error: NO_PLAN };
  const ran = new Set(
    [from, to].filter((day) => isDay(day) && activitiesBetween(userId, day, day, file).some(isRun)),
  );
  const error = moveError(moved, from, to, ran);
  if (error) return { error };
  // Keyed by the plan's date, so a second move replaces the first and moving back deletes it.
  const planned = (day: string) => runOn(moved, day)?.planned_date ?? day;
  const other = runOn(moved, to);
  saveMoves(userId, [[planned(from), to], ...(other ? [[planned(to), from] as const] : [])], file);
  return { warnings: savedWarnings(userId, to, file) };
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

/** Saves a move, or with `to` equal to `from` puts the run back on its planned day. */
export function saveMove(userId: string, from: string, to: string, file = dbPath()): void {
  saveMoves(userId, [[from, to]], file);
}

/** Saves several moves together (a swap is two), all or nothing. Creates the file and table on first use. */
export function saveMoves(userId: string, moves: (readonly [from: string, to: string])[], file = dbPath()): void {
  writeTable(
    TABLES.moves,
    (db) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const [from, to] of moves) {
          if (to === from) {
            db.prepare("DELETE FROM moves WHERE user_id = ? AND from_date = ?").run(userId, from);
          } else {
            db.prepare(
              `INSERT INTO moves (user_id, from_date, to_date, saved_at) VALUES (?, ?, ?, ?)
               ON CONFLICT(user_id, from_date) DO UPDATE SET to_date = excluded.to_date, saved_at = excluded.saved_at`,
            ).run(userId, from, to, new Date().toISOString());
          }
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
