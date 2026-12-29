// Planned runs made longer or shorter, saved from the run page or from Claude (mcp.ts). plan.json stays as written; pages
// read the plan through currentPlan (moves.ts), which applies these before the moves. Server-only for
// the database parts.

import { activitiesBetween, dbPath, readTable, writeTable, type Activity } from "./activities";
import { checkPlan, historyRange, newFindings } from "./check";
import type { Finding } from "./rules";
import { km, shortDayLabel } from "./format";
import { savedLiftDays, withLifts } from "./lifts";
import { currentPlan } from "./moves";
import { runOn, type Plan, type Run } from "./plan";
import { getPlan, NO_PLAN } from "./plans";
import { savedRunDays, withRunDays } from "./rundays";
import { TABLES } from "./scope";
import { countedFrom, lastSynced } from "./sync";
import { isRun, statusOf } from "./week";

/** Planned date → the run's new distance in metres. Keyed by the plan's date, like Moves. */
export type Changes = Record<string, number>;

/** Shorter than a shakeout or longer than an ultra is a typo, not a plan. */
export const MIN_M = 1000;
export const MAX_M = 50_000;

/** Why a run can't be `distance_m` long, or undefined when it can. */
export function lengthError(distance_m: number): string | undefined {
  if (Number.isInteger(distance_m) && distance_m >= MIN_M && distance_m <= MAX_M) return undefined;
  return `Pick a distance from ${km(MIN_M)} to ${km(MAX_M)} km, in whole metres.`;
}

/** The plan with each changed run at its new distance. Apply before withMoves: changes are keyed by the plan's date. */
export function withChanges(plan: Plan, changes: Changes): Plan {
  if (Object.keys(changes).length === 0) return plan;
  return {
    ...plan,
    weeks: plan.weeks.map((week) => ({
      ...week,
      sessions: week.sessions.map((s) =>
        s.kind === "run" && changes[s.date] !== undefined ? changed(s, changes[s.date]) : s,
      ),
    })),
  };
}

/** `run` at `distance_m`; a run that goes by time keeps its pace, so its time scales with it. */
function changed(run: Run, distance_m: number): Run {
  const planned = run.planned_distance_m ?? run.distance_m;
  const result: Run = { ...run, distance_m, planned_distance_m: planned };
  if (planned === distance_m) delete result.planned_distance_m;
  if (run.duration_s !== undefined) result.duration_s = Math.round((run.duration_s * distance_m) / run.distance_m);
  return result;
}

/** What a change would do: why it can't happen, or the safety warnings the plan would then have on that day. */
export type ChangeResult = { error: string } | { warnings: string[] };

/**
 * Checks setting the run planned on `planned`, and now on `day` (another day once it's moved), to
 * `distance_m` against the safety rules: the change is refused when it adds an error-level finding the
 * plan didn't already have, or lengthens a run that already has one. `activities` are Garmin's runs for
 * the rules' history (check.ts). `after` is the plan once changed, when more changes than the distance.
 */
export function checkChange(
  changed: Plan,
  activities: Activity[],
  planned: string,
  distance_m: number,
  today: string,
  day = planned,
  from = today,
  after = withChanges(changed, { [planned]: distance_m }),
): ChangeResult {
  const run = runOn(changed, planned);
  if (!run) return { error: "There's no run planned on that day." };
  if (day < today) return { error: "That run is in the past." };
  const bad = lengthError(distance_m);
  if (bad) return { error: bad };
  const added = newFindings(changed, after, activities, today, from).find((f) => f.severity === "error");
  if (added) return { error: added.day === planned ? added.message : `${shortDayLabel(added.day)}: ${added.message}` };
  return { warnings: checkPlan(after, activities, today, from).filter((f) => f.day === planned).map((f) => f.message) };
}

/** How far over the cap in checkDone still passes, so a length that reads the same as what was run is allowed. */
const ROUNDING_M = 100;

/**
 * checkChange for `run`, already done, `ran` being that day's runs. The longest single one counts, as in the
 * rules, unless the plan has the run on a later day: they'd count it there, where nothing that long was run.
 * Never refused for a safety rule, since it's been run, but says what the rules newly make of the plan.
 */
function checkDone(current: Rules, run: Run, ran: Activity[], distance_m: number, today: string, after: Plan): ChangeResult {
  const bad = lengthError(distance_m);
  if (bad) return { error: bad };
  const planned = run.planned_date ?? run.date;
  const counted = planned > run.date ? [] : ran.map((a) => a.distance_m);
  const most = Math.max(run.distance_m, run.planned_distance_m ?? 0, ...counted);
  if (distance_m > most + ROUNDING_M) return { error: `You've already run that day, so its plan can't go over ${km(most)} km.` };
  const errors = (plan: Plan) => checkPlan(plan, current.history, today, current.from).filter((f) => f.severity === "error");
  const before = new Set(errors(current.plan).map((f) => f.day));
  return {
    warnings: errors(after)
      .filter((f) => !before.has(f.day))
      .map((f) => `${shortDayLabel(f.day)}: ${f.message}`),
  };
}

/** What the safety rules check a change against: see changedPlan. */
export type Rules = { plan: Plan; history: Activity[]; from: string; synced?: string };

/**
 * The user's plan with the runs added, edited and deleted, saved changes and lift days but not the moves, the Garmin runs before `from` (from
 * 30 days before the plan), `from`, the first day counted as planned (countedFrom in sync.ts), and when Garmin
 * last synced:
 * what the safety rules check, since they look at the plan's own days (the Plan check page, Claude's
 * check_plan). Lift days are kept by the day they're on, so they don't shift those days. Undefined before
 * they've imported a plan.
 */
export function changedPlan(
  userId: string,
  today: string,
  file = dbPath(),
): Rules | undefined {
  const written = getPlan(userId, file);
  if (!written) return undefined;
  const changed = withLifts(
    withChanges(withRunDays(written, savedRunDays(userId, file)), savedChanges(userId, file)),
    savedLiftDays(userId, file),
  );
  const synced = lastSynced(userId, file);
  const from = countedFrom(synced, today);
  const range = historyRange(changed, from);
  return { plan: changed, history: activitiesBetween(userId, range.from, range.to, file), from, synced };
}

/** The rules' findings, as the Plan check page shows them. Undefined before the user has a plan. */
export function planFindings(userId: string, today: string, file = dbPath()): Finding[] | undefined {
  const current = changedPlan(userId, today, file);
  return current && checkPlan(current.plan, current.history, today, current.from);
}

/**
 * Checks making the run planned on `planned` (now on `day`) `distance_m` long, `after` being the plan with that
 * done: by the safety rules for a run to come, or by checkDone's limits for one already done.
 */
export function checkRun(
  userId: string,
  current: Rules,
  planned: string,
  distance_m: number,
  today: string,
  day: string,
  file: string,
  after = withChanges(current.plan, { [planned]: distance_m }),
): ChangeResult {
  const run = runOn(currentPlan(userId, today, file) ?? current.plan, day);
  const ran = activitiesBetween(userId, day, day, file).filter(isRun);
  const sum = (of: "distance_m" | "duration_s") => ran.reduce((total, a) => total + a[of], 0);
  const same = run && (run.planned_date ?? day) === planned && ran.length > 0;
  // One only part run today can still be made longer, so the rules check that as for any run to come.
  const underWay = same && statusOf([run], { distance_m: sum("distance_m"), duration_s: sum("duration_s") }, day, today) === "upcoming";
  return same && !(underWay && distance_m > run.distance_m)
    ? checkDone(current, run, ran, distance_m, today, after)
    : checkChange(current.plan, current.history, planned, distance_m, today, day, current.from, after);
}

/**
 * Sets the run planned on `planned` (now on `day`) to `distance_m` if checkChange allows it, or with no distance
 * puts it back to the plan's. A run already done can be shortened freely, but be no longer than was run or planned:
 * the rules may still count it as planned, so a longer one would raise the limit on the long runs to come.
 */
export function tryChange(
  userId: string,
  planned: string,
  distance_m: number | undefined,
  today: string,
  day = planned,
  file = dbPath(),
): ChangeResult {
  if (distance_m === undefined) {
    // Steps the runner edited stay (resetRun in editworkout.ts puts those back), at the plan's own distance.
    const edited = savedRunDays(userId, file)[planned];
    const own = edited?.edited ? ownDistance(getPlan(userId, file), planned) : undefined;
    saveChange(userId, planned, own === edited?.distance_m ? undefined : own, file);
    return { warnings: [] };
  }
  const current = changedPlan(userId, today, file);
  if (!current) return { error: NO_PLAN };
  const result = checkRun(userId, current, planned, distance_m, today, day, file);
  if (!("error" in result)) saveChange(userId, planned, distance_m, file);
  return result;
}

const ownDistance = (written: Plan | undefined, day: string) => written && runOn(written, day)?.distance_m;

/** Every change the user saved. A missing file or table means nothing has changed. */
export function savedChanges(userId: string, file = dbPath()): Changes {
  return readTable(
    "changes",
    {},
    (db) => {
      const rows = db.prepare("SELECT planned_date, distance_m FROM changes WHERE user_id = ?").all(userId) as {
        planned_date: string;
        distance_m: number;
      }[];
      return Object.fromEntries(rows.map((r) => [r.planned_date, r.distance_m]));
    },
    file,
  );
}

/** Saves a change, or with no distance puts the run back to the plan's. Creates the file and table on first use. */
export function saveChange(userId: string, planned: string, distance_m: number | undefined, file = dbPath()): void {
  writeTable(
    TABLES.changes,
    (db) => {
      if (distance_m === undefined) {
        db.prepare("DELETE FROM changes WHERE user_id = ? AND planned_date = ?").run(userId, planned);
      } else {
        db.prepare(
          `INSERT INTO changes (user_id, planned_date, distance_m, saved_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, planned_date) DO UPDATE SET distance_m = excluded.distance_m, saved_at = excluded.saved_at`,
        ).run(userId, planned, distance_m, new Date().toISOString());
      }
    },
    file,
  );
}
