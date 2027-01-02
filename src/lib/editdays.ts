// Adding a run to a day and deleting one, checked against the plan as it stands. Server-only.

import { activitiesBetween, dbPath } from "./activities";
import { changedPlan, lengthError, planFindings, type ChangeResult } from "./changes";
import { checkPlan } from "./check";
import { shortDayLabel } from "./format";
import { canDelete, currentPlan, savedPlan, savedWarnings } from "./moves";
import { allSessions, isDay, runOn, type Plan, type Run } from "./plan";
import { parseWorkout } from "./planfile";
import { getPlan, NO_PLAN } from "./plans";
import { ADD_TYPES, newRun, savedRunDays, saveRunDay, withRunDays, type AddType } from "./rundays";
import type { Finding } from "./rules";
import { usualPace } from "./shoes";
import { noLength, pacesFor, totalled, unsizedStep } from "./steps";
import { isRun, weekBounds } from "./week";

const findingKey = (f: Finding) => `${f.code} ${f.day}`;

/** `plan` with `run` as well as whatever is on its day. */
function withRun(plan: Plan, run: Run): Plan {
  const start = weekBounds(plan, run.date)?.start;
  return { ...plan, weeks: plan.weeks.map((w) => (w.start === start ? { ...w, sessions: [...w.sessions, run] } : w)) };
}

/**
 * Adds a `type` run of `distance_m` to `date`, a day from today on with no run. Refused, like a longer run
 * (changes.ts), when it breaks a safety rule. The fields come from the client, so they're checked here.
 */
export function tryAddRun(userId: string, date: string, type: string, distance_m: number, today: string, file = dbPath()): ChangeResult {
  if (!(ADD_TYPES as readonly string[]).includes(type)) return { error: "Pick a kind of run." };
  return addRun(userId, date, (shown) => newRun(shown, type as AddType, date, distance_m), today, file);
}

/** tryAddRun for a run built in the workout editor: any type but a race, its distance worked out from its steps. */
export function tryAddWorkout(userId: string, date: string, value: unknown, today: string, file = dbPath()): ChangeResult {
  const parsed = parseWorkout(value);
  if ("error" in parsed) return parsed;
  const { workout } = parsed;
  if (workout.type === "race") return { error: "Pick a kind of run." };
  const open = unsizedStep(workout.blocks ?? []);
  if (open) return { error: noLength(open) };
  return addRun(
    userId,
    date,
    (shown) => ({ date, kind: "run", ...totalled(workout, pacesFor(shown, usualPace(userId, today, file))), added: true }),
    today,
    file,
  );
}

function addRun(userId: string, date: string, build: (shown: Plan) => Run, today: string, file: string): ChangeResult {
  // savedPlan first: a read error should fail the save, where currentPlan would fall back to the plan as written.
  const saved = savedPlan(userId, file);
  const shown = currentPlan(userId, today, file);
  const rules = changedPlan(userId, today, file);
  if (!saved || !shown || !rules) return { error: NO_PLAN };
  if (!isDay(date) || !weekBounds(shown, date)) return { error: "Pick a day in your plan." };
  if (date < today) return { error: "That day is in the past." };
  const run = build(shown);
  const bad = lengthError(run.distance_m);
  if (bad) return { error: bad };
  if (runOn(shown, date)) return { error: "That day already has a run." };
  if (activitiesBetween(userId, date, date, file).some(isRun)) return { error: "You've already run that day." };

  // Checked on the day it will be run, whichever planned date it's kept under below.
  const before = new Set(checkPlan(rules.plan, rules.history, today, rules.from).map(findingKey));
  const after = checkPlan(withRun(rules.plan, run), rules.history, today, rules.from);
  const broken = after.find((f) => f.severity === "error" && (f.day === date || !before.has(findingKey(f))));
  if (broken) return { error: broken.message };

  // A run Cadent lined up may only look gone from this day. If so, save where it put the week's runs.
  const lined = runOn(saved, date) !== undefined;
  const runs = allSessions(lined ? shown : saved).filter((s): s is Run => s.kind === "run");
  const moves = lined ? runs.filter((r) => r.lined_up).map((r) => [r.planned_date!, r.date] as const) : [];
  // Rows are keyed by planned date, and a run moved off this day still holds its key. Following the moves from
  // here ends at a planned date nothing holds: the new run is kept under that one, and moved here.
  const dayOf = new Map(runs.map((r) => [r.planned_date ?? r.date, r.date]));
  let key = date;
  while (dayOf.has(key)) {
    const next = dayOf.get(key)!;
    dayOf.delete(key);
    key = next;
  }
  saveRunDay(userId, key, { ...run, date: key }, key === date ? moves : [...moves, [key, date]], file);
  const notes = after.filter((f) => f.day === date).map((f) => f.message);
  return { warnings: [...new Set([...notes, ...savedWarnings(userId, date, file)])] };
}

/** What deleting the run now on `date` would do: why it can't be deleted, or what the safety rules would newly say about the days to come. */
export function checkDelete(userId: string, date: string, today: string, file = dbPath()): ChangeResult {
  const shown = currentPlan(userId, today, file);
  const rules = changedPlan(userId, today, file);
  if (!shown || !rules) return { error: NO_PLAN };
  const run = isDay(date) ? runOn(shown, date) : undefined;
  if (!run) return { error: "There's no run on that day to delete." };
  if (!canDelete(shown, run, activitiesBetween(userId, date, date, file).some(isRun))) {
    return { error: run.date === shown.race.date ? "The race stays in the plan." : "That run is done, so it stays." };
  }
  const without = withRunDays(rules.plan, { [run.planned_date ?? date]: null });
  const before = new Set(checkPlan(rules.plan, rules.history, today, rules.from).map(findingKey));
  return {
    warnings: checkPlan(without, rules.history, today, rules.from)
      .filter((f) => f.day >= today && !before.has(findingKey(f)))
      .map((f) => `${shortDayLabel(f.day)}: ${f.message}`),
  };
}

/** Deletes the run now on `date`. One the plan wrote can be put back (putBackRun). */
export function tryDeleteRun(userId: string, date: string, today: string, file = dbPath()): ChangeResult {
  const written = getPlan(userId, file);
  // As in tryAddRun: a read error fails here instead of being checked against the plan as written.
  if (!written || !savedPlan(userId, file)) return { error: NO_PLAN };
  const result = checkDelete(userId, date, today, file);
  if ("error" in result) return result;
  const key = runOn(currentPlan(userId, today, file)!, date)?.planned_date ?? date;
  saveRunDay(userId, key, runOn(written, key) ? null : undefined, [], file);
  return result;
}

/** The plan's own runs that were deleted and can go back, by day: those whose day has no run now. */
export function deletedRuns(userId: string, today: string, file = dbPath()): Map<string, Run> {
  const written = getPlan(userId, file);
  const saved = savedPlan(userId, file);
  const shown = currentPlan(userId, today, file);
  if (!written || !saved || !shown) return new Map();
  return new Map(
    Object.entries(savedRunDays(userId, file)).flatMap(([date, run]) => {
      const own = runOn(written, date);
      return run === null && own && !runOn(saved, date) && !runOn(shown, date) ? [[date, own] as const] : [];
    }),
  );
}

/**
 * Puts back the plan's run deleted from `date`. Never refused, like putting a changed distance back to the
 * plan's, but it says what the safety rules make of the run as the plan now stands.
 */
export function putBackRun(userId: string, date: string, today: string, file = dbPath()): ChangeResult {
  if (!deletedRuns(userId, today, file).has(date)) return { error: "There's no deleted run to put back on that day." };
  saveRunDay(userId, date, undefined, [], file);
  const notes = (planFindings(userId, today, file) ?? []).filter((f) => f.day === date).map((f) => f.message);
  return { warnings: [...new Set([...notes, ...savedWarnings(userId, date, file)])] };
}
