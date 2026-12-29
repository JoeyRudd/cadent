// Working with two versions of a plan: what changed between them, bringing a draft up to date with a plan
// that changed under it, and turning a finished draft into a plan. All plans here are clean (cleanPlan in
// planfile.ts). No database: drafts.ts stores the results.

import type { Activity } from "./activities";
import { withChanges } from "./changes";
import { withLifts } from "./lifts";
import { autoMoves, withMoves } from "./moves";
import { allSessions, type Lift, type Plan, type Run, type Session } from "./plan";
import { cleanPlan } from "./planfile";
import type { Layers } from "./plans";
import { withRunDays } from "./rundays";
import { addDays, isRun } from "./week";

type PlanWeek = Plan["weeks"][number];
export type Day = { runs: Run[]; lifts: Lift[] };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const runsOf = (sessions: Session[]) => sessions.filter((s): s is Run => s.kind === "run");
const liftsOf = (sessions: Session[]) => sessions.filter((s): s is Lift => s.kind === "lift");
const weekDays = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i));

/** A plan by day: each day of its weeks with what's on it. */
function daysOf(plan: Plan | undefined): Map<string, Day> {
  return new Map(
    (plan?.weeks ?? []).flatMap((week) =>
      weekDays(week.start).map((date) => {
        const sessions = week.sessions.filter((s) => s.date === date);
        return [date, { runs: runsOf(sessions), lifts: liftsOf(sessions) }] as const;
      }),
    ),
  );
}

/** Whether two plans say the same, whichever order a day's run and lift are in. */
export function samePlan(a: Plan | undefined, b: Plan | undefined): boolean {
  const parts = (p: Plan | undefined) =>
    p && [p.name, p.race, Object.entries(p.zones), p.weeks.map((w) => [w.index, w.start, w.cutback]), [...daysOf(p)]];
  return same(parts(a), parts(b));
}

/** The plan with everything saved over it, as savedPlan (moves.ts) shows it. */
export function layered({ plan, runDays, changes, moves, liftDays }: Layers): Plan {
  return withLifts(withMoves(withChanges(withRunDays(plan, runDays), changes), moves), liftDays);
}

/** `layered` as a plan of its own, without the notes the app keeps on a run. */
export function flat(layers: Layers): Plan {
  const clean = cleanPlan(layered(layers));
  if ("error" in clean) throw new Error(`The saved plan doesn't read back: ${clean.error}`);
  return clean.plan;
}

/** What a draft changes: each day that differs, the weeks added, removed or made lighter or not, and which of the plan's own details. */
export type PlanDiff = {
  days: { date: string; before: Day; after: Day }[];
  weeks: { start: string; change: "added" | "removed" | "cutback" }[];
  details: ("name" | "race" | "zones")[];
};

const EMPTY: Day = { runs: [], lifts: [] };

export function planDiff(before: Plan | undefined, after: Plan): PlanDiff {
  const [was, now] = [daysOf(before), daysOf(after)];
  const weeks = (plan?: Plan) => new Map((plan?.weeks ?? []).map((w) => [w.start, w]));
  const [wasWeeks, nowWeeks] = [weeks(before), weeks(after)];
  return {
    days: [...new Set([...was.keys(), ...now.keys()])]
      .sort()
      .map((date) => ({ date, before: was.get(date) ?? EMPTY, after: now.get(date) ?? EMPTY }))
      .filter((d) => !same(d.before, d.after)),
    weeks: [...new Set([...wasWeeks.keys(), ...nowWeeks.keys()])].sort().flatMap((start): PlanDiff["weeks"] => {
      const [a, b] = [wasWeeks.get(start), nowWeeks.get(start)];
      if (!a) return [{ start, change: "added" }];
      if (!b) return [{ start, change: "removed" }];
      return a.cutback === b.cutback ? [] : [{ start, change: "cutback" }];
    }),
    details: (["name", "race", "zones"] as const).filter((key) => !same(before?.[key], after[key])),
  };
}

export const isUnchanged = (diff: PlanDiff) => diff.days.length + diff.weeks.length + diff.details.length === 0;

/**
 * The days from today on that are already spoken for: today once there's a run on it, and a day whose run (today's
 * included) was done early, on another day (autoMoves). A draft can't change them any more than it can the past.
 */
export function doneDays(live: Plan, activities: Activity[], today: string): string[] {
  const ran = new Set(activities.filter(isRun).map((a) => a.date));
  const early = Object.entries(autoMoves(live, activities, today)).flatMap(([from, to]) => (from >= today && ran.has(to) ? [from] : []));
  return [...new Set([...(ran.has(today) ? [today] : []), ...early])].sort();
}

/**
 * `draft` with every day before `today`, and each of `done`, as `live` has it. A week that's under way stays even
 * if the draft leaves it out. One the live plan doesn't have loses its past days, unless `keepPast`: going back to
 * a plan shouldn't cost it the weeks only it had.
 */
export function withLocked(draft: Plan, live: Plan | undefined, today: string, done: string[] = [], keepPast = false): Plan {
  if (!live) return draft;
  const locked = (day: string) => day < today || done.includes(day);
  const held = new Map(live.weeks.filter((w) => weekDays(w.start).some(locked)).map((w) => [w.start, w]));
  const drafted = new Map(draft.weeks.map((w) => [w.start, w]));
  const covered = new Set(live.weeks.map((w) => w.start));
  const weeks = [...new Set([...held.keys(), ...drafted.keys()])].sort().flatMap((start): PlanWeek[] => {
    const [was, now] = [held.get(start), drafted.get(start)];
    if (keepPast && now && !covered.has(start)) return [now];
    if (addDays(start, 6) < today) return was ? [was] : [];
    if (!now) return [was!];
    const sessions = [...(was?.sessions ?? []).filter((s) => locked(s.date)), ...now.sessions.filter((s) => !locked(s.date))];
    return [{ ...now, sessions: sessions.sort((a, b) => a.date.localeCompare(b.date)) }];
  });
  // Weeks from two plans can share a number: carry on from the one before.
  let last = -1;
  // Nothing left, when the draft is all in the past and the live plan hasn't begun: a plan has to have weeks.
  return { ...draft, weeks: (weeks.length > 0 ? weeks : live.weeks).map((week) => ({ ...week, index: (last = week.index > last ? week.index : last + 1) })) };
}

/** The days runs moved between from `before` to `after`, each with every day it's tied to: one that lost a type of run and one that gained it. */
function movedBetween(before: Map<string, Day>, after: Map<string, Day>): Map<string, string[]> {
  const types = (days: Map<string, Day>, day: string) => new Set((days.get(day)?.runs ?? []).map((r) => r.type));
  const moved = [...new Set([...before.keys(), ...after.keys()])].map((day) => {
    const [was, now] = [types(before, day), types(after, day)];
    return { day, lost: [...was].filter((t) => !now.has(t)), gained: [...now].filter((t) => !was.has(t)) };
  });
  const groups = new Map<string, string[]>();
  for (const from of moved) {
    for (const to of moved) {
      if (!from.lost.some((t) => to.gained.includes(t))) continue;
      const group = [...new Set([from.day, to.day, ...(groups.get(from.day) ?? []), ...(groups.get(to.day) ?? [])])];
      for (const day of group) groups.set(day, group);
    }
  }
  return groups;
}

/**
 * `draft`, started from `base`, brought up to date with `live`, the plan as it now is: whatever the draft left
 * alone follows the live plan, and whatever it changed stays. `clashes` are the days changed in both, differently,
 * where the draft's version is the one kept. The days a run moved between in the live plan go together, so a run the
 * draft changed isn't also taken from where the live plan put it.
 */
export function mergeDraft(base: Plan, draft: Plan, live: Plan): { plan: Plan; clashes: string[] } {
  const clashes = new Set<string>();
  const pick = <T>(was: T | undefined, mine: T, theirs: T, day?: string): T => {
    if (same(was, mine)) return theirs;
    if (day && !same(was, theirs) && !same(mine, theirs)) clashes.add(day);
    return mine;
  };
  const weeksOf = (plan: Plan) => new Map(plan.weeks.map((w) => [w.start, w]));
  const [was, mine, theirs] = [weeksOf(base), weeksOf(draft), weeksOf(live)];
  const [wasDays, myDays, theirDays] = [daysOf(base), daysOf(draft), daysOf(live)];

  const linked = movedBetween(wasDays, theirDays);
  const touched = (day: string) => !same(wasDays.get(day)?.runs, myDays.get(day)?.runs);
  const pickRuns = (day: string): Run[] => {
    const [w, m, t] = [wasDays, myDays, theirDays].map((days) => days.get(day)?.runs ?? []);
    if (!(linked.get(day) ?? []).some(touched)) return pick(w, m, t, day);
    if (!same(m, t)) clashes.add(day);
    return m;
  };

  const weeks = [...new Set([...mine.keys(), ...theirs.keys()])].sort().flatMap((start): PlanWeek[] => {
    const [b, m, t] = [was.get(start), mine.get(start), theirs.get(start)];
    // Added to the live plan since, or taken out of the draft.
    if (!m) return b ? [] : [t!];
    if (!t) return b && same({ ...b, index: 0 }, { ...m, index: 0 }) ? [] : [m];
    const sessions = weekDays(start).flatMap((day): Session[] => [
      ...pickRuns(day),
      ...pick(wasDays.get(day)?.lifts, myDays.get(day)!.lifts, theirDays.get(day)!.lifts, day),
    ]);
    return [{ ...m, cutback: pick(b?.cutback, m.cutback, t.cutback), sessions }];
  });
  const plan = {
    name: pick(base.name, draft.name, live.name),
    race: pick(base.race, draft.race, live.race),
    zones: pick(base.zones, draft.zones, live.zones),
    // Both plans removed different weeks until none was left: keep the draft's.
    weeks: weeks.length > 0 ? weeks : draft.weeks,
  };
  return { plan, clashes: [...clashes] };
}

/** `target` with nothing saved over it. */
const bare = (target: Plan): Omit<Layers, "picks"> => ({ plan: target, runDays: {}, changes: {}, moves: {}, liftDays: {} });

/**
 * What to save so the user's plan reads as `target`, given what's saved now. A day `target` leaves alone keeps the
 * plan as written and what was saved over it, so its edits can still be reset and its moves undone. A day it
 * changes is written into the plan, and what was saved over it goes. Picked shoes follow their runs.
 */
export function compose(base: Layers, target: Plan): Layers {
  const shown = layered(base);
  const diff = planDiff(flat(base), target);
  const inTarget = new Set(target.weeks.flatMap((w) => weekDays(w.start)));
  const runs = new Set(diff.days.filter((d) => !same(d.before.runs, d.after.runs)).map((d) => d.date));
  const lifts = new Set(diff.days.filter((d) => !same(d.before.lifts, d.after.lifts)).map((d) => d.date));

  // A moved run is on one day and written on another, so changing either means writing both.
  const links = runsOf(allSessions(shown)).flatMap((r) => (r.planned_date ? [[r.planned_date, r.date] as const] : []));
  for (const [from, to] of links) if (!inTarget.has(from) || !inTarget.has(to)) runs.add(from).add(to);
  for (let size = -1; size !== runs.size; ) {
    size = runs.size;
    for (const [from, to] of links) if (runs.has(from) || runs.has(to)) runs.add(from).add(to);
  }

  const written = new Map(base.plan.weeks.map((w) => [w.start, w.sessions]));
  const keep = <T>(rows: Record<string, T>, changed: Set<string>) =>
    Object.fromEntries(Object.entries(rows).filter(([date]) => inTarget.has(date) && !changed.has(date)));
  const moved = new Map(links);
  const kept = {
    plan: {
      ...target,
      weeks: target.weeks.map((week) => {
        const isKept = (s: Session) => !(s.kind === "run" ? runs : lifts).has(s.date);
        const sessions = [...(written.get(week.start) ?? []).filter(isKept), ...week.sessions.filter((s) => !isKept(s))];
        return { ...week, sessions: sessions.sort((a, b) => a.date.localeCompare(b.date)) };
      }),
    },
    runDays: keep(base.runDays, runs),
    changes: keep(base.changes, runs),
    // One that had no effect could start to once the day it points at is free.
    moves: Object.fromEntries(Object.entries(keep(base.moves, runs)).filter(([from, to]) => moved.get(from) === to)),
    liftDays: keep(base.liftDays, lifts),
  };
  // The point of it all: the plan reads as `target`. If the parts ever don't add up to it, write all of it out.
  const next = { ...(samePlan(flat({ ...kept, picks: {} }), target) ? kept : bare(target)), picks: {} };
  return { ...next, picks: followPicks(base.picks, shown, layered(next)) };
}

/** Each picked pair on the run it was picked for, wherever `after` has it: where it was if the run is the same, else where that run went, else on what took its place if it's the same type. Otherwise the pick goes. */
function followPicks(picks: Layers["picks"], before: Plan, after: Plan): Layers["picks"] {
  const content = ({ type, distance_m, duration_s, zone, pace_s_per_km, extras, blocks }: Run) =>
    JSON.stringify([type, distance_m, duration_s, zone, pace_s_per_km, extras, blocks]);
  const [was, now] = [runsOf(allSessions(before)), runsOf(allSessions(after))];
  const stayed = (r: Run) => was.some((w) => w.date === r.date && content(w) === content(r));
  const result: Layers["picks"] = {};
  for (const [key, shoe] of Object.entries(picks)) {
    const run = was.find((r) => (r.planned_date ?? r.date) === key);
    if (!run) continue;
    const there = now.filter((r) => r.date === run.date);
    const to =
      there.find((r) => content(r) === content(run)) ??
      now.find((r) => content(r) === content(run) && !stayed(r) && result[r.planned_date ?? r.date] === undefined) ??
      there.find((r) => r.type === run.type);
    if (to) result[to.planned_date ?? to.date] = shoe;
  }
  return result;
}
