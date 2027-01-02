// The plan editor's changes to a draft: each one works on a whole plan, and is saved through drafts.ts, which
// checks it. Everything in a PlanEdit can come from the browser. Server-only.

import { dbPath } from "./activities";
import { lengthError } from "./changes";
import { isUnchanged } from "./draftplan";
import { checkDraft, discardDraft, getDraft, saveDraft, startDraft, viewDraft, type Draft, type DraftError } from "./drafts";
import { NOT_LONG } from "./editworkout";
import { shortDayLabel } from "./format";
import { LIFT_NAMES, liftKind } from "./lifts";
import { moveError } from "./moves";
import { isDay, runOn, type Block, type Plan, type Run, type Session } from "./plan";
import { parseWorkout } from "./planfile";
import { NO_PLAN } from "./plans";
import { usualPace } from "./shoes";
import { pacesFor, sizeBlocks, totalled, type Paces } from "./steps";
import { addDays, mondayOf, weekBounds } from "./week";

/** One change: a run moved (or swapped), its day's run set or deleted, a day's lift, a whole week, or the plan's own details. */
export type PlanEdit =
  | { kind: "move"; from: string; to: string }
  /** `workout` null deletes the run. `later` gives it to every later run of its type too. */
  | { kind: "run"; date: string; workout: unknown; later?: boolean }
  /** `name` is one of LIFT_NAMES, or "" for none. */
  | { kind: "lift"; date: string; name: string }
  | { kind: "lighter"; start: string }
  /** Puts the week's runs and lifts in the next `weeks` weeks too, in place of theirs. */
  | { kind: "copy"; start: string; weeks: number }
  | { kind: "addWeek" }
  | { kind: "removeWeek"; start: string }
  | { kind: "details"; name: string; race: Plan["race"]; zones: Plan["zones"] };

type Edited = { plan: Plan } | { error: string };

const DONE = { error: "That day is done, so it can't change." };
const NO_WEEK = { error: "That week isn't in the plan any more." };
/** The safety rules' shortest run: making a week lighter doesn't take one below it. */
const SHORTEST_M = 5000;
/** How much of each run a lighter week keeps. */
const LIGHTER = 0.75;
export const MAX_WEEKS = 200;

const isRaceDay = (plan: Plan, date: string) => date === plan.race.date && runOn(plan, date)?.type === "race";

/** The plan with every session put through `edit`, and `add` put in its week. */
function withSessions(plan: Plan, edit: (session: Session) => Session[], add: Session[] = []): Plan {
  const all = [...plan.weeks.flatMap((w) => w.sessions).flatMap(edit), ...add];
  return {
    ...plan,
    weeks: plan.weeks.map((w) => ({ ...w, sessions: all.filter((s) => mondayOf(s.date) === w.start).sort((a, b) => a.date.localeCompare(b.date)) })),
  };
}

/** The later runs of the type of the one on `date` that can still change. */
export function laterRuns(plan: Plan, date: string, isLocked: (date: string) => boolean): Run[] {
  const type = runOn(plan, date)?.type;
  return plan.weeks
    .flatMap((w) => w.sessions)
    .filter((s): s is Run => s.kind === "run" && s.type === type && s.date > date && !isRaceDay(plan, s.date) && !isLocked(s.date));
}

/** How many of the weeks after the one starting on `start` it can be copied to: up to race week, which stays as it is and isn't copied. */
export function weeksToCopy(plan: Plan, start: string): number {
  if (start === mondayOf(plan.race.date)) return 0;
  const after = plan.weeks.slice(plan.weeks.findIndex((w) => w.start === start) + 1);
  const race = after.findIndex((w) => w.start === mondayOf(plan.race.date));
  return race < 0 ? after.length : race;
}

/** Whether the week starting on `start` can go: only the last one, so the plan has no gap, and not race week or one under way. */
export function canRemoveWeek(plan: Plan, start: string, today: string): boolean {
  return plan.weeks.length > 1 && plan.weeks.at(-1)!.start === start && start > today && mondayOf(plan.race.date) !== start;
}

/** A run with about a quarter less in it: one repeat fewer when it has enough of them, or else shorter, each of its steps too. */
export function lighter(run: Run, paces: Paces): Run {
  if (run.type === "race" || run.type === "shakeout") return run;
  const { distance_m, duration_s } = run;
  const part = Math.max(LIGHTER, SHORTEST_M / distance_m);
  if (part >= 1) return run;
  // Each step with a length first, or one without would take up what the repeat leaves. Its distance is worked out
  // again from its steps when the draft is saved.
  const blocks = sizeBlocks(run, paces);
  if (blocks.some((b) => b.reps && b.reps > 2)) return { ...run, blocks: blocks.map((b) => (b.reps && b.reps > 2 ? { ...b, reps: b.reps - 1 } : b)) };
  // Rounded up to whole minutes and 100 m, so strides and short rests stay as they are.
  const cut = (b: Block): Block => ({
    ...b,
    ...(b.duration_s !== undefined && { duration_s: Math.min(b.duration_s, Math.ceil((b.duration_s * part) / 60) * 60) }),
    ...(b.distance_m !== undefined && { distance_m: Math.min(b.distance_m, Math.ceil((b.distance_m * part) / 100) * 100) }),
    ...(b.steps && { steps: b.steps.map(cut) }),
  });
  if (blocks.length > 0) return { ...run, blocks: blocks.map(cut) };
  const metres = distance_m * part;
  if (duration_s === undefined) return { ...run, distance_m: Math.min(distance_m, Math.ceil(metres / 500) * 500) };
  const seconds = Math.min(duration_s, Math.ceil((duration_s * metres) / distance_m / 300) * 300);
  return { ...run, duration_s: seconds, distance_m: Math.round((distance_m * seconds) / duration_s) };
}

/** `plan` with one edit made to it, or why it can't be. `locked` are the days from today on that are done. */
export function editPlan(plan: Plan, edit: PlanEdit, today: string, locked: string[] = [], paces = pacesFor(plan)): Edited {
  const isLocked = (date: string) => date < today || locked.includes(date);
  const week = "start" in edit ? plan.weeks.find((w) => w.start === edit.start) : undefined;
  if ("start" in edit && !week) return NO_WEEK;

  switch (edit.kind) {
    case "move": {
      const { from, to } = edit;
      const error = moveError(plan, from, to, new Set(locked));
      if (error) return { error };
      if (isLocked(from) || isLocked(to)) return DONE;
      const swap = { [from]: to, [to]: from };
      return { plan: withSessions(plan, (s) => [s.kind === "run" && swap[s.date] ? { ...s, date: swap[s.date] } : s]) };
    }
    case "run": {
      const { date, workout, later } = edit;
      if (!isDay(date) || !weekBounds(plan, date)) return { error: "Pick a day in your plan." };
      if (isLocked(date)) return DONE;
      const race = isRaceDay(plan, date);
      if (workout === null) return race ? { error: "The race stays on race day." } : { plan: withSessions(plan, (s) => (s.kind === "run" && s.date === date ? [] : [s])) };
      const parsed = parseWorkout(workout);
      if ("error" in parsed) return parsed;
      const isRace = parsed.workout.type === "race";
      if (race && !isRace) return { error: "The race stays a race." };
      // A time trial or tune-up race on another day is one already.
      if (isRace && runOn(plan, date)?.type !== "race") return { error: "Only the run on race day can be the race." };
      const made = totalled(parsed.workout, paces);
      const bad = lengthError(made.distance_m);
      if (bad) return { error: bad };
      const days = new Set([date, ...(later ? laterRuns(plan, date, isLocked).map((r) => r.date) : [])]);
      const runs = [...days].map((day): Run => ({ date: day, kind: "run", ...made }));
      return { plan: withSessions(plan, (s) => (s.kind === "run" && days.has(s.date) ? [] : [s]), runs) };
    }
    case "lift": {
      const { date, name } = edit;
      if (!isDay(date) || !weekBounds(plan, date) || (name !== "" && !(LIFT_NAMES as readonly string[]).includes(name))) {
        return { error: "Pick a day and a kind of lift." };
      }
      if (isLocked(date)) return DONE;
      // "Upper" picked for "Upper (light)" is the one it has.
      const same = name !== "" && plan.weeks.some((w) => w.sessions.some((s) => s.kind === "lift" && s.date === date && liftKind(s.name) === name));
      return same ? { plan } : { plan: withSessions(plan, (s) => (s.kind === "lift" && s.date === date ? [] : [s]), name ? [{ date, kind: "lift", name }] : []) };
    }
    case "lighter": {
      const made = { ...week!, cutback: true, sessions: week!.sessions.map((s) => (s.kind === "run" && !isLocked(s.date) ? lighter(s, paces) : s)) };
      return { plan: { ...plan, weeks: plan.weeks.map((w) => (w === week ? made : w)) } };
    }
    case "copy": {
      const from = plan.weeks.indexOf(week!);
      if (!Number.isInteger(edit.weeks) || edit.weeks < 1 || edit.weeks > weeksToCopy(plan, edit.start)) return { error: "There aren't that many weeks before the race." };
      return {
        plan: {
          ...plan,
          weeks: plan.weeks.map((w, i) => {
            if (i <= from || i > from + edit.weeks) return w;
            const days = (Date.parse(w.start) - Date.parse(edit.start)) / 86_400_000;
            return { ...w, cutback: week!.cutback, sessions: week!.sessions.map((s) => ({ ...s, date: addDays(s.date, days) })) };
          }),
        },
      };
    }
    case "addWeek":
      return { plan: withWeeksTo(plan, addDays(plan.weeks.at(-1)!.start, 7)) };
    case "removeWeek":
      return canRemoveWeek(plan, edit.start, today) ? { plan: { ...plan, weeks: plan.weeks.slice(0, -1) } } : { error: "Only the last week can be removed, and not race week." };
    case "details": {
      const { name, race, zones } = edit;
      const next = { ...plan, name, race, zones };
      const was = plan.race;
      if (race?.date === was.date && race.distance_m === was.distance_m) return { plan: next };
      if (typeof race?.date !== "string" || !isDay(race.date)) return { error: "Pick the day of the race." };
      if (race.date < today || race.date < plan.weeks[0].start) return { error: "Pick a race day that's still to come." };
      if (race.date > addDays(today, 7 * MAX_WEEKS)) return { error: "That race is too far off." };
      if (isLocked(race.date) && race.date !== was.date) return DONE;
      const longer = withWeeksTo(next, race.date);
      // An imported plan can skip a week.
      if (!weekBounds(longer, race.date)) return { error: "Your plan has no week for that day. Pick another." };
      const run = isRaceDay(plan, was.date) ? runOn(plan, was.date) : undefined;
      if (!run) return { plan: longer };
      // The race's own run goes with it, in place of any run on its new day.
      const moved = { ...run, date: race.date, ...(race.distance_m !== was.distance_m && { distance_m: race.distance_m, duration_s: undefined, blocks: undefined }) };
      return { plan: withSessions(longer, (s) => (s.kind === "run" && (s.date === was.date || s.date === race.date) ? [] : [s]), [moved]) };
    }
    default:
      return { error: "That change isn't one Cadent knows." };
  }
}

/** The plan with empty weeks added at its end until one has `date` in it. */
function withWeeksTo(plan: Plan, date: string): Plan {
  const weeks = [...plan.weeks];
  for (let last = weeks.at(-1)!; addDays(last.start, 6) < date; last = weeks.at(-1)!) {
    weeks.push({ index: last.index + 1, start: addDays(last.start, 7), cutback: false, sessions: [] });
  }
  return { ...plan, weeks };
}

/** Makes `edits` one after the other, all or none. */
function editAll(plan: Plan, edits: PlanEdit[], today: string, locked: string[], paces: Paces): Edited {
  let next: Edited = { plan };
  for (const edit of edits) {
    if ("error" in next) return next;
    next = editPlan(next.plan, edit, today, locked, paces);
  }
  return next;
}

/** Earlier versions of each user's draft, the newest last, each with the version its edit made: undoing is only right from there. */
type Step = { plan: Plan; after: string };
// On globalThis for the same reason as the run editor's (editworkout.ts). A restart loses them, not the draft.
const steps = ((globalThis as { cadentDraftSteps?: Map<string, Step[]> }).cadentDraftSteps ??= new Map<string, Step[]>());
const MAX_UNDO = 30;

const STALE: DraftError = { error: "Your draft changed in the meantime. Take another look first.", stale: true };

/** The draft `version` names, or a new one when there's none yet. */
function opened(userId: string, version: string | undefined, today: string, file: string): Draft | DraftError {
  const draft = getDraft(userId, today, file);
  if (draft?.version !== version) return STALE;
  return draft ?? startDraft(userId, today, file);
}

/** Makes `edits` to the user's draft, starting one when `version`, the draft they were looking at, is undefined. */
export function editDraft(userId: string, version: string | undefined, edits: PlanEdit[], today: string, file = dbPath()): Draft | DraftError {
  const draft = opened(userId, version, today, file);
  if ("error" in draft) return draft;
  const edited = editAll(draft.plan, edits, today, draft.locked, pacesFor(draft.plan, usualPace(userId, today, file)));
  const saved = "error" in edited ? edited : saveDraft(userId, draft.version, edited.plan, today, file);
  if ("error" in saved) {
    // One started only for this has nothing in it.
    if (version === undefined) discardDraft(userId, file);
    return saved;
  }
  // Earlier steps only follow on if the draft hasn't changed since: the live plan may have been merged into it.
  steps.set(userId, [...(canUndo(userId, version) ? steps.get(userId)! : []), { plan: draft.plan, after: saved.version }].slice(-MAX_UNDO));
  return saved;
}

/** Whether undoDraft can take the draft back a step from `version`. */
export const canUndo = (userId: string, version: string | undefined) => version !== undefined && steps.get(userId)?.at(-1)?.after === version;

/** Takes the draft back to before its last edit. Back at the plan as it is, there's no draft any more (undefined). */
export function undoDraft(userId: string, version: string, today: string, file = dbPath()): Draft | DraftError | undefined {
  if (!canUndo(userId, version)) return { error: "That can't be undone any more." };
  const all = steps.get(userId)!;
  const saved = saveDraft(userId, version, all.at(-1)!.plan, today, file);
  if ("error" in saved) return saved;
  const rest = all.slice(0, -1);
  // The one before made this version, in all but name.
  steps.set(userId, rest.map((step, i) => (i === rest.length - 1 ? { ...step, after: saved.version } : step)));
  if (rest.length > 0 || !isUnchanged(saved.diff)) return saved;
  discardDraft(userId, file);
}

/** Throws the draft away, if it's still the one they were looking at. */
export function dropDraft(userId: string, version: string, today: string, file = dbPath()): DraftError | undefined {
  if (getDraft(userId, today, file)?.version !== version) return STALE;
  discardDraft(userId, file);
}

/** What the safety rules would newly say about the draft with `edits` made, beyond what they say already. `day` is the one being edited, which its own notes leave out. Saves nothing. */
export function checkEdits(userId: string, edits: PlanEdit[], day: string, today: string, file = dbPath()): { error: string } | { warnings: string[] } {
  const draft = viewDraft(userId, today, file);
  if (!draft) return { error: NO_PLAN };
  const edited = editAll(draft.plan, edits, today, draft.locked, pacesFor(draft.plan, usualPace(userId, today, file)));
  if ("error" in edited) return edited;
  const found = checkDraft(userId, edited.plan, today, file);
  if ("error" in found) return found;
  const known = new Set([...draft.errors, ...draft.warnings].map((f) => f.day + f.message));
  const notes = found.filter((f) => !known.has(f.day + f.message)).map((f) => (f.day === day ? f.message : `${shortDayLabel(f.day)}: ${f.message}`));
  const wasLong = runOn(draft.plan, day)?.type === "long" && edits.some((e) => e.kind === "run" && runOn(edited.plan, day)?.type !== "long");
  return { warnings: [...new Set([...(wasLong ? [NOT_LONG] : []), ...notes])] };
}
