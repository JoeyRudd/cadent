// Planned runs made longer or shorter, saved from the run page or from Claude (mcp.ts). plan.json stays as written; pages
// read the plan through currentPlan (moves.ts), which applies these before the moves. Server-only for
// the database parts.

import { activitiesBetween, dbPath, readTable, writeTable, type Activity } from "./activities";
import { checkPlan, historyRange } from "./check";
import type { Finding } from "./rules";
import { km } from "./format";
import { savedLiftDays, withLifts } from "./lifts";
import { currentPlan } from "./moves";
import { runOn, type Plan, type Run } from "./plan";
import { getPlan, NO_PLAN } from "./plans";
import { savedRunDays, withRunDays } from "./rundays";
import { TABLES } from "./scope";
import { countedFrom, lastSynced } from "./sync";
import { isRun } from "./week";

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
  if (run.duration_s !== undefined) result.duration_s = Math.round((run.duration_s * distance_m) / run.distance_m);
  return result;
}

/** What a change would do: why it can't happen, or the safety warnings the plan would then have on that day. */
export type ChangeResult = { error: string } | { warnings: string[] };

/**
 * Checks setting the run planned on `planned`, and now on `day` (another day once it's moved), to
 * `distance_m` against the safety rules: the change is refused when it adds an error-level finding the
 * plan didn't already have, or lengthens a run that already has one. `activities` are Garmin's runs for
 * the rules' history (check.ts).
 */
export function checkChange(
  changed: Plan,
  activities: Activity[],
  planned: string,
  distance_m: number,
  today: string,
  day = planned,
  from = today,
): ChangeResult {
  const run = runOn(changed, planned);
  if (!run) return { error: "There's no run planned on that day." };
  if (day < today) return { error: "That run is in the past." };
  const bad = lengthError(distance_m);
  if (bad) return { error: bad };
  const key = (f: { code: string; day: string }) => `${f.code} ${f.day}`;
  const before = new Set(checkPlan(changed, activities, today, from).filter((f) => f.severity === "error").map(key));
  const after = checkPlan(withChanges(changed, { [planned]: distance_m }), activities, today, from);
  const longer = distance_m > run.distance_m;
  const added = after.find((f) => f.severity === "error" && (!before.has(key(f)) || (longer && f.day === planned)));
  if (added) return { error: added.message };
  return { warnings: after.filter((f) => f.day === planned).map((f) => f.message) };
}

/**
 * `changes` as the safety rules count them: a run already done counts at the distance Garmin recorded, so
 * changing its planned length afterwards can't raise or lower the limit on the long runs to come.
 */
function countedChanges(userId: string, changes: Changes, today: string, file: string): Changes {
  const shown = Object.keys(changes).length > 0 ? currentPlan(userId, today, file) : undefined;
  if (!shown) return changes;
  const ran = activitiesBetween(userId, shown.weeks[0].start, today, file).filter(isRun);
  const counted = { ...changes };
  for (const s of shown.weeks.flatMap((w) => w.sessions)) {
    const planned = s.kind === "run" ? (s.planned_date ?? s.date) : undefined;
    if (planned === undefined || changes[planned] === undefined) continue;
    const that = ran.filter((a) => a.date === s.date);
    if (that.length > 0) counted[planned] = that.reduce((sum, a) => sum + a.distance_m, 0);
  }
  return counted;
}

/**
 * The user's plan with the runs added and deleted, saved changes and lift days but not the moves, the Garmin runs before `from` (from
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
): { plan: Plan; history: Activity[]; from: string; synced?: string } | undefined {
  const written = getPlan(userId, file);
  if (!written) return undefined;
  const changed = withLifts(
    withChanges(withRunDays(written, savedRunDays(userId, file)), countedChanges(userId, savedChanges(userId, file), today, file)),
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
 * Sets the run planned on `planned` (now on `day`) to `distance_m` if checkChange allows it, or with no distance
 * puts it back to the plan's. A run already done can be any length: it's only what the run is compared with,
 * since the rules count what was run (countedChanges).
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
    saveChange(userId, planned, undefined, file);
    return { warnings: [] };
  }
  const current = changedPlan(userId, today, file);
  if (!current) return { error: NO_PLAN };
  const run = runOn(currentPlan(userId, today, file) ?? current.plan, day);
  const done = run && (run.planned_date ?? day) === planned && activitiesBetween(userId, day, day, file).some(isRun);
  const bad = lengthError(distance_m);
  const result: ChangeResult = !done
    ? checkChange(current.plan, current.history, planned, distance_m, today, day, current.from)
    : bad
      ? { error: bad }
      : { warnings: [] };
  if (!("error" in result)) saveChange(userId, planned, distance_m, file);
  return result;
}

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
