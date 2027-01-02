// Editing a run step by step, for one run or for it and the later ones of its type. Saved in the run_days
// layer (rundays.ts) and checked like a changed distance (changes.ts). Server-only.

import { activitiesBetween, dbPath } from "./activities";
import { changedPlan, checkRun, lengthError } from "./changes";
import { newFindings } from "./check";
import { shortDayLabel } from "./format";
import { currentPlan, savedPlan, savedWarnings, tryMove } from "./moves";
import { allSessions, isDay, runOn, type Block, type Plan, type Run } from "./plan";
import { parseWorkout, type Workout } from "./planfile";
import { getPlan, NO_PLAN } from "./plans";
import { resetRunDay, restoreLayers, savedLayers, saveEdits, withRunDays, type Layers } from "./rundays";
import { settleShoes, usualPace } from "./shoes";
import { noLength, pacesFor, sizeBlocks, totalled, unsizedStep, type Paces } from "./steps";
import { isRun } from "./week";

/** Just this run, or this one and every later run of its type still to do. */
export type EditScope = "one" | "later";

/** Why an edit can't be saved, or the run as it would be, the days of the runs it changes, and the safety rules' notes. */
export type EditResult = { error: string } | { run: Workout; days: string[]; warnings: string[] };

/** What changing a long run to another type comes with. */
export const NOT_LONG = "This is no longer checked as a long run.";

const planned = (run: Run) => run.planned_date ?? run.date;
const isRace = (plan: Plan, run: Run) => run.type === "race" && run.date === plan.race.date;

/** What the workout editor opens the run now on `day` with: every step given a length, and the paces its live total uses (stepTotals). */
export function editableRun(
  userId: string,
  day: string,
  today: string,
  file = dbPath(),
): { run: Run; blocks: Block[]; paces: Paces; later: string[] } | undefined {
  const shown = currentPlan(userId, today, file);
  const run = shown && isDay(day) ? runOn(shown, day) : undefined;
  if (!run) return undefined;
  const paces = pacesFor(shown, usualPace(userId, today, file));
  return { run, blocks: sizeBlocks(run, paces), paces, later: laterRuns(userId, shown!, run, today, file).map((r) => r.date) };
}

/** The runs of `run`'s type after it that are still to do, the race left out. */
function laterRuns(userId: string, shown: Plan, run: Run, today: string, file: string): Run[] {
  const ranToday = activitiesBetween(userId, today, today, file).some(isRun);
  return allSessions(shown).filter(
    (s): s is Run =>
      s.kind === "run" && s.type === run.type && s.date > run.date && !isRace(shown, s) && (ranToday ? s.date > today : s.date >= today),
  );
}

/** Works out an edit and checks it. `save` holds the runs to keep, by planned date. */
function edit(userId: string, day: string, value: unknown, scope: EditScope, today: string, file: string): { error: string } | (Exclude<EditResult, { error: string }> & { save: Run[] }) {
  // savedPlan first: a read error should fail the save, where currentPlan would fall back to the plan as written.
  const saved = savedPlan(userId, file);
  const shown = currentPlan(userId, today, file);
  const rules = changedPlan(userId, today, file);
  if (!saved || !shown || !rules) return { error: NO_PLAN };
  const run = isDay(day) ? runOn(shown, day) : undefined;
  if (!run) return { error: "There's no run on that day to edit." };
  if (scope !== "one" && scope !== "later") return { error: "Pick which runs to change." };

  const parsed = parseWorkout(value);
  if ("error" in parsed) return parsed;
  const open = unsizedStep(parsed.workout.blocks ?? []);
  if (open) return { error: noLength(open) };
  const workout = totalled(parsed.workout, pacesFor(shown, usualPace(userId, today, file)));
  const bad = lengthError(workout.distance_m);
  if (bad) return { error: bad };
  if (isRace(shown, run) && workout.type !== "race") return { error: "The race stays a race." };
  // Its shoes go by its type, so a run already done would change pairs.
  if (workout.type !== run.type && activitiesBetween(userId, day, day, file).some(isRun)) {
    return { error: "That run is done, so its type stays." };
  }

  const all = [run, ...(scope === "later" ? laterRuns(userId, shown, run, today, file) : [])];
  const save = all.map((r): Run => ({ date: planned(r), kind: "run", ...workout, ...(r.added ? { added: true } : { edited: true }) }));
  // For the rules, each replaces the run already on its planned day, added or not.
  const replace = (plan: Plan, runs: Run[]) =>
    withRunDays(plan, Object.fromEntries(runs.map((r) => [r.date, { ...r, added: undefined, edited: true }])));
  const after = replace(rules.plan, save);
  const result = checkRun(userId, rules, planned(run), workout.distance_m, today, day, file, after);
  if ("error" in result) return result;

  // A finished run is never refused for the rules, but the ones changed with it still are.
  const found = newFindings(replace(rules.plan, save.slice(0, 1)), after, rules.history, today, rules.from);
  const broken = found.find((f) => f.severity === "error");
  if (broken) return { error: `${shortDayLabel(broken.day)}: ${broken.message}` };
  const notes = found.filter((f) => f.day !== planned(run)).map((f) => `${shortDayLabel(f.day)}: ${f.message}`);
  // The 110% limit is for long runs only, so it stops covering this one.
  const unchecked = run.type === "long" && workout.type !== "long" ? [NOT_LONG] : [];
  return { run: workout, days: all.map((r) => r.date), warnings: [...new Set([...unchecked, ...result.warnings, ...notes])], save };
}

/** What tryEditRun would do, without saving: the preview for "all later runs like this". */
export function checkEditRun(userId: string, day: string, value: unknown, scope: EditScope, today: string, file = dbPath()): EditResult {
  const result = edit(userId, day, value, scope, today, file);
  return "error" in result ? result : { run: result.run, days: result.days, warnings: result.warnings };
}

/**
 * Makes the run now on `day` the workout in `value`: `type`, then either `blocks` or `distance_m` (with
 * `duration_s` to go by time), and `zone`, `pace_s_per_km` and `extras` if it has them. All of it comes from the
 * client, so it's checked, and with blocks the distance and time are worked out here. Refused, with nothing
 * saved, when it adds a safety-rule error on any day. With scope "later", so are the later runs of its type.
 */
export function tryEditRun(userId: string, day: string, value: unknown, scope: EditScope, today: string, file = dbPath()): EditResult {
  const result = edit(userId, day, value, scope, today, file);
  if ("error" in result) return result;
  saveEdits(userId, result.save, file);
  const warnings = [...new Set([...result.warnings, ...savedWarnings(userId, day, file)])];
  return { run: result.run, days: result.days, warnings };
}

/** What the editor saves together: the workout, for one run or the later ones too, and the run's new day. Either can be left out. */
export type RunEdit = { workout?: unknown; scope: EditScope; to?: string };

/** Saves a RunEdit for the run now on `day`, all or nothing, and says which day it's on after. It can be undone (undoEdit). */
export function trySaveRun(userId: string, day: string, { workout, scope, to }: RunEdit, today: string, file = dbPath()): { error: string } | { day: string; warnings: string[] } {
  return undoable(userId, day, file, () => {
    if (to === undefined) {
      if (workout === undefined) return { day, warnings: [] };
      const edited = tryEditRun(userId, day, workout, scope, today, file);
      return "error" in edited ? edited : { day, warnings: edited.warnings };
    }
    const edited = workout === undefined ? { save: [], warnings: [] } : edit(userId, day, workout, scope, today, file);
    if ("error" in edited) return edited;
    saveEdits(userId, edited.save, file);
    const moved = tryMove(userId, day, to, file);
    // The week's rest-day notes come from the move, as the run is no longer on the day it was edited on.
    return "error" in moved ? moved : { day: to, warnings: [...new Set([...edited.warnings, ...moved.warnings])] };
  });
}

/** Each user's last save, until the next one: where it can go back to, and how it left things. */
type Undo = { day: string; before: Layers; after: string };
// On globalThis, as each page's bundle has its own copy of this module. Lost on a restart, which is fine for an offer that lasts seconds.
const undos = ((globalThis as { cadentUndos?: Map<string, Undo> }).cadentUndos ??= new Map<string, Undo>());

/** Everything undoing would write over, or that what it puts back was made for. */
const stateKey = (userId: string, file: string) => JSON.stringify([getPlan(userId, file), savedLayers(userId, file)]);

/** Runs `save` and remembers how to undo it. When it's refused or fails partway, everything goes back. */
function undoable<T extends object>(userId: string, day: string, file: string, save: () => T): T {
  const before = savedLayers(userId, file);
  const old = stateKey(userId, file);
  const putBack = () => stateKey(userId, file) !== old && restoreLayers(userId, before, file);
  let result: T;
  try {
    result = save();
  } catch (error) {
    putBack();
    throw error;
  }
  if ("error" in result) putBack();
  else undos.set(userId, { day, before, after: stateKey(userId, file) });
  return result;
}

/** Undoes the user's last save from the editor, unless something has changed since. Never refused for the safety rules: the plan was like that before. */
export function undoEdit(userId: string, file = dbPath()): { error: string } | { day: string } {
  const undo = undos.get(userId);
  if (!undo || undo.after !== stateKey(userId, file)) return { error: "That can't be undone any more." };
  restoreLayers(userId, undo.before, file);
  undos.delete(userId);
  return { day: undo.day };
}

/** Puts the run now on `day` back to the plan's workout and length. The day it was moved to and its shoes stay. Never refused, like putBackRun, but says what the rules make of it. */
export function resetRun(userId: string, day: string, today: string, file = dbPath()): { error: string } | { warnings: string[] } {
  const saved = savedPlan(userId, file);
  const shown = currentPlan(userId, today, file);
  if (!saved || !shown) return { error: NO_PLAN };
  const run = isDay(day) ? runOn(shown, day) : undefined;
  if (!run) return { error: "There's no run on that day to reset." };
  if (run.added) return { error: "You added that run, so the plan has no version of it." };
  return undoable(userId, day, file, () => {
    // While the edit still says what type each finished run was, which its shoes go by.
    settleShoes(userId, today, file);
    resetRunDay(userId, planned(run), file);
    const rules = changedPlan(userId, today, file);
    const notes = rules ? newFindings(undefined, rules.plan, rules.history, today, rules.from).filter((f) => f.day === planned(run)) : [];
    return { warnings: [...new Set([...notes.map((f) => f.message), ...savedWarnings(userId, day, file)])] };
  });
}
