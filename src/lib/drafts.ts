// The plan editor's draft: one per user, saved as they go. The real plan changes only when it's applied, and
// the plan it replaces is kept so they can go back. Server-only.
//
// A draft is a whole plan as the user sees theirs, with the runs they moved, edited, added and deleted already
// in it (`flat` in draftplan.ts). It's kept with the plan it was started from, so when the live plan changes
// under it the two can be merged.

import { createHash, randomUUID } from "node:crypto";

import { activitiesBetween, dbPath, readTable, writeTable } from "./activities";
import { historyRange, newFindings } from "./check";
import { compose, doneDays, flat, isUnchanged, mergeDraft, planDiff, samePlan, withLocked, type PlanDiff } from "./draftplan";
import { shortDayLabel } from "./format";
import { allSessions, type Plan, type Run } from "./plan";
import { cleanPlan, MAX_PLAN_CHARS } from "./planfile";
import { NO_PLAN, previousLayers, replacePlan, savedLayers } from "./plans";
import type { Finding } from "./rules";
import { TABLES } from "./scope";
import { savedShoes, settleShoes, usualPace } from "./shoes";
import { pacesFor, totalled } from "./steps";
import { countedFrom, lastSynced } from "./sync";
import { mondayOf } from "./week";

export type Draft = {
  /** Changes with every save. Send it back with the next one, so a second phone can't overwrite the first. */
  version: string;
  plan: Plan;
  /** The user's plan as it is now; undefined when they don't have one yet. */
  live?: Plan;
  /** What applying it would change. */
  diff: PlanDiff;
  /** What the safety rules newly say, from today on. With any error it can't be applied. */
  errors: Finding[];
  warnings: Finding[];
  /** Days changed both here and in the live plan since the draft was started: the draft's version is shown. */
  clashes: string[];
  /** Days from today on that can't change, as their run is done. Days before today never can. */
  locked: string[];
};

/** `stale`: the draft or the plan has changed since, so load it again (getDraft). `errors`: every problem, when there are several. */
export type DraftError = { error: string; errors?: string[]; stale?: true };

const NO_DRAFT: DraftError = { error: "There's no draft. Start one first.", stale: true };
const STALE: DraftError = { error: "Your plan changed in the meantime. Take another look first.", stale: true };

type Row = { version: string; plan: Plan; base?: Plan; clashes: string[] };

function readDraft(userId: string, file: string): Row | undefined {
  return readTable(
    "plan_drafts",
    undefined,
    (db) => {
      const row = db.prepare("SELECT version, json, base, clashes FROM plan_drafts WHERE user_id = ?").get(userId) as
        | { version: string; json: string; base: string | null; clashes: string }
        | undefined;
      return (
        row && {
          version: row.version,
          plan: JSON.parse(row.json) as Plan,
          base: row.base === null ? undefined : (JSON.parse(row.base) as Plan),
          clashes: JSON.parse(row.clashes) as string[],
        }
      );
    },
    file,
  );
}

function writeDraft(userId: string, { plan, base, clashes }: Omit<Row, "version">, file: string): Row {
  const version = randomUUID();
  writeTable(
    TABLES.plan_drafts,
    (db) =>
      db
        .prepare("INSERT OR REPLACE INTO plan_drafts (user_id, version, json, base, clashes, saved_at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(userId, version, JSON.stringify(plan), base ? JSON.stringify(base) : null, JSON.stringify(clashes), new Date().toISOString()),
    file,
  );
  return { version, plan, base, clashes };
}

/** The user's plan as they see it, what it's made of, and the days from today on that are done. */
function current(userId: string, today: string, file: string) {
  const layers = savedLayers(userId, file);
  if (!layers) return { done: [] };
  const live = flat(layers);
  return { layers, live, done: doneDays(live, activitiesBetween(userId, live.weeks[0].start, today, file), today) };
}

/** What the safety rules newly say about `next`, from today on. */
function findings(userId: string, live: Plan | undefined, next: Plan, today: string, file: string): Finding[] {
  const counted = countedFrom(lastSynced(userId, file), today);
  const ranges = [next, ...(live ? [live] : [])].map((plan) => historyRange(plan, counted));
  const from = ranges.map((r) => r.from).sort()[0];
  const to = ranges.map((r) => r.to).sort().at(-1)!;
  return newFindings(live, next, activitiesBetween(userId, from, to, file), today, counted).filter(
    // A week's rest-day note is on its Monday, which can be past in the week under way.
    (f) => f.day >= (f.severity === "error" ? today : mondayOf(today)),
  );
}

function describe(userId: string, row: Row, { live, done }: { live?: Plan; done: string[] }, today: string, file: string): Draft {
  const diff = planDiff(live, row.plan);
  const changed = new Set(diff.days.map((d) => d.date));
  const found = findings(userId, live, row.plan, today, file);
  return {
    version: row.version,
    plan: row.plan,
    ...(live && { live }),
    diff,
    errors: found.filter((f) => f.severity === "error"),
    warnings: found.filter((f) => f.severity === "warning"),
    clashes: row.clashes.filter((day) => changed.has(day)).sort(),
    locked: done,
  };
}

/**
 * The user's draft, brought up to date first: days gone by, and runs done, are as the live plan has them, and
 * whatever the live plan changed since shows wherever the draft hadn't changed it too (`clashes`).
 */
export function getDraft(userId: string, today: string, file = dbPath()): Draft | undefined {
  let row = readDraft(userId, file);
  if (!row) return undefined;
  const now = current(userId, today, file);
  const moved = now.live !== undefined && !samePlan(row.base, now.live);
  // One started with no plan has nothing in common with a plan that came after it: it stays as it is.
  const merged = moved && row.base ? mergeDraft(row.base, row.plan, now.live!) : { plan: row.plan, clashes: [] };
  const plan = withLocked(merged.plan, now.live, today, now.done);
  if (moved || !samePlan(plan, row.plan)) {
    row = writeDraft(userId, { plan, base: now.live, clashes: [...new Set([...row.clashes, ...merged.clashes])] }, file);
  }
  return describe(userId, row, now, today, file);
}

/** The draft, or what one started now would be: then there's no `version`, and nothing is saved. Undefined without a plan. */
export function viewDraft(userId: string, today: string, file = dbPath()): (Omit<Draft, "version"> & { version?: string }) | undefined {
  const draft = getDraft(userId, today, file);
  if (draft) return draft;
  const now = current(userId, today, file);
  return now.live && { ...describe(userId, { version: "", plan: now.live, clashes: [] }, now, today, file), version: undefined };
}

/** A run's contents, whichever day it's on. */
const contents = (run: Run) => JSON.stringify({ ...run, date: undefined });

/**
 * `value` as a plan the draft can hold. Every run with steps has its distance worked out from them, except one
 * already in a plan in `known`, on any day: those keep the distance they have. Past and done days are the live plan's.
 */
function settle(userId: string, value: unknown, known: (Plan | undefined)[], live: Plan | undefined, done: string[], today: string, file: string): { plan: Plan } | DraftError {
  const read = cleanPlan(value);
  if ("error" in read) return read;
  const runs = new Set(known.flatMap((plan) => (plan ? allSessions(plan) : [])).flatMap((s) => (s.kind === "run" ? [contents(s)] : [])));
  const paces = pacesFor(read.plan, usualPace(userId, today, file));
  const weeks = read.plan.weeks.map((week) => ({
    ...week,
    sessions: week.sessions.map((s) => (s.kind === "run" && s.blocks?.length && !runs.has(contents(s)) ? { date: s.date, kind: s.kind, ...totalled(s, paces) } : s)),
  }));
  // Read again: steps can add up to more than a run can be, and the live plan's weeks count towards the limit too.
  const clean = cleanPlan(withLocked({ ...read.plan, weeks }, live, today, done));
  if ("plan" in clean && JSON.stringify(clean.plan).length > MAX_PLAN_CHARS) return { error: "That plan is too big." };
  return clean;
}

/** Starts a draft from the user's plan as it is, or returns the one they have. */
export function startDraft(userId: string, today: string, file = dbPath()): Draft | DraftError {
  const draft = getDraft(userId, today, file);
  if (draft) return draft;
  const now = current(userId, today, file);
  if (!now.live) return { error: NO_PLAN };
  return describe(userId, writeDraft(userId, { plan: now.live, base: now.live, clashes: [] }, file), now, today, file);
}

/**
 * Starts a draft holding `plan`, a whole plan from the browser or an import, which someone with no plan can do
 * too. Refused when there's a draft already, unless `replace`.
 */
export function createDraft(userId: string, plan: unknown, today: string, replace = false, file = dbPath()): Draft | DraftError {
  const old = readDraft(userId, file);
  if (old && !replace) return { error: "You already have a draft. Apply it or discard it first." };
  const now = current(userId, today, file);
  const settled = settle(userId, plan, [now.live, now.layers?.plan], now.live, now.done, today, file);
  if ("error" in settled) return settled;
  const diff = planDiff(now.live, settled.plan);
  if (isUnchanged(diff)) return { error: "That's the same as your plan now." };
  return describe(userId, writeDraft(userId, { plan: settled.plan, base: now.live, clashes: [] }, file), now, today, file);
}

/**
 * Saves the draft as `plan`, the whole of it, from the browser: it's checked like an imported file, and changes to
 * past or done days are ignored. `version` is the one the browser loaded; if the draft has changed since, nothing is saved.
 */
export function saveDraft(userId: string, version: string, plan: unknown, today: string, file = dbPath()): Draft | DraftError {
  const row = readDraft(userId, file);
  if (!row) return NO_DRAFT;
  if (row.version !== version) return STALE;
  const now = current(userId, today, file);
  const settled = settle(userId, plan, [row.plan, now.live, now.layers?.plan], row.base, now.done, today, file);
  if ("error" in settled) return settled;
  writeDraft(userId, { plan: settled.plan, base: row.base, clashes: row.clashes }, file);
  // Read back, so a live plan that changed since the browser loaded this is merged in.
  return getDraft(userId, today, file)!;
}

/** What the safety rules would newly say with `plan` as the draft. Saves nothing. */
export function checkDraft(userId: string, plan: Plan, today: string, file = dbPath()): Finding[] | DraftError {
  const row = readDraft(userId, file);
  const now = current(userId, today, file);
  const settled = settle(userId, plan, [row?.plan, now.live, now.layers?.plan], row?.base ?? now.live, now.done, today, file);
  return "error" in settled ? settled : findings(userId, now.live, settled.plan, today, file);
}

export function discardDraft(userId: string, file = dbPath()): void {
  writeTable(TABLES.plan_drafts, (db) => void db.prepare("DELETE FROM plan_drafts WHERE user_id = ?").run(userId), file);
}

/**
 * Makes the draft the user's plan. The days it leaves alone keep their moves, edits, lift days and shoe picks
 * (`compose`), and the plan stops following the shipped one. Refused when it has a new safety-rule error, or when
 * it isn't the `version` the user was looking at, a live plan that changed since included.
 */
export function applyDraft(userId: string, version: string, today: string, file = dbPath()): { plan: Plan; warnings: Finding[] } | DraftError {
  const draft = getDraft(userId, today, file);
  if (!draft) return NO_DRAFT;
  if (draft.version !== version) return STALE;
  if (isUnchanged(draft.diff)) return { error: "The draft has no changes yet." };
  const [broken] = draft.errors;
  if (broken) return { error: `${shortDayLabel(broken.day)}: ${broken.message}` };
  // First, while the old plan still says what kind of run each one was.
  settleShoes(userId, today, file);
  const layers = savedLayers(userId, file) ?? undefined;
  const next = layers ? compose(layers, draft.plan) : { plan: draft.plan, runDays: {}, changes: {}, moves: {}, liftDays: {}, picks: {} };
  replacePlan(userId, next, file, true);
  return { plan: draft.plan, warnings: draft.warnings };
}

/** Names the user's plan as it is now: any change to it gives another. For undoing a draft only while it's still what was applied. */
export function livePlanId(userId: string, today: string, file = dbPath()): string {
  return createHash("sha256").update(JSON.stringify(current(userId, today, file).live ?? null)).digest("hex");
}

/** The plan goBack would return to, and when it was replaced. */
export function previousPlan(userId: string, file = dbPath()): { name: string; replaced_at: string } | undefined {
  const previous = previousLayers(userId, file);
  return previous && { name: previous.layers.plan.name, replaced_at: previous.saved_at };
}

/**
 * Goes back to the plan before the last one was applied or imported, with the moves, edits, lift days and shoe
 * picks it had then, and following the shipped plan again if it did. Past and done days stay as they are now. The
 * plan it replaces becomes the previous one, so going back twice changes nothing. Never refused, like putBackRun,
 * but says what the safety rules newly make of it.
 */
export function goBack(userId: string, today: string, file = dbPath()): { warnings: Finding[] } | { error: string } {
  const previous = previousLayers(userId, file)?.layers;
  const now = current(userId, today, file);
  if (!previous || !now.live) return { error: "There's no earlier plan to go back to." };
  const target = withLocked(flat(previous), now.live, today, now.done, true);
  const warnings = findings(userId, now.live, target, today, file);
  settleShoes(userId, today, file);
  const next = compose(previous, target);
  const { shoes } = savedShoes(userId, file);
  const wearable = (id: string | null) => id === null || shoes.some((s) => s.id === id && !s.retired);
  replacePlan(
    userId,
    {
      ...next,
      picks: Object.fromEntries(Object.entries(next.picks).filter(([, id]) => wearable(id))),
      // Written the same as it was, it's the same plan, so it follows what it followed.
      follows: samePlan(next.plan, previous.plan) ? previous.follows : undefined,
    },
    file,
  );
  return { warnings };
}
