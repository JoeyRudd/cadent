// The training plan (schema cadent.plan/v1) and lookups by local date. Each user's plan is in the database
// (plans.ts); data/plan.json is the one the app shipped with, kept for the first account (scope.ts).
// Dates are "YYYY-MM-DD" strings, so they compare correctly as plain strings.

import planJson from "../../data/plan.json";

/** Where a user's days are counted until they say otherwise: the zone the app was first used in. */
export const DEFAULT_TIME_ZONE = "America/Toronto";

export type RunType = "easy" | "long" | "tempo" | "intervals" | "recovery" | "shakeout" | "race";

export type Block = {
  label: string;
  reps?: number;
  distance_m?: number;
  duration_s?: number;
  pace_s_per_km?: [number, number];
  hr_ceiling?: number;
  /** The recovery between reps, by time or by distance: never both. */
  recovery_s?: number;
  recovery_m?: number;
  zone?: string;
  /** Ends when the runner presses the lap button: `duration_s` or `distance_m` is then only an estimate. */
  lap_button?: true;
  /** A repeat of several steps, done in order `reps` times. Its steps hold the lengths and targets, and can't repeat themselves. */
  steps?: Block[];
};

export type Extra = { type: string; reps?: number | [number, number]; duration_s: number };

export type Run = {
  date: string;
  kind: "run";
  type: RunType;
  /** The plan's distance; for a run that goes by time, the "~10 km" backup. */
  distance_m: number;
  /** Target time, for a run that goes by time ("65 min easy"). */
  duration_s?: number;
  zone?: string;
  /** Target pace: a single value (shown as "~6:45 /km") or a [fast, slow] range. */
  pace_s_per_km?: number | [number, number];
  extras?: Extra[];
  blocks?: Block[];
  /** Set by withMoves (moves.ts) on a run moved off the day the plan gave it. */
  planned_date?: string;
  /** Set by currentPlan (moves.ts) on a run lined up with the day Garmin recorded it, or rolled on to a free day: it moves itself. */
  lined_up?: boolean;
  /** Set on a run made longer or shorter (withChanges in changes.ts, withRunDays in rundays.ts): the plan's own distance. */
  planned_distance_m?: number;
  /** Set on a run the runner added themselves (rundays.ts): the plan as written doesn't have it. */
  added?: boolean;
  /** Set on one of the plan's own runs the runner edited (rundays.ts): the plan as written has another version of it. */
  edited?: boolean;
};

export type Lift = {
  date: string;
  kind: "lift";
  name: string;
  after_run?: boolean;
};

export type Session = Run | Lift;

export type Plan = {
  name: string;
  race: { date: string; distance_m: number; goal_time_s: number };
  zones: Record<string, [number, number]>;
  weeks: { index: number; start: string; cutback: boolean; sessions: Session[] }[];
};

/** The plan the app shipped with, which the first account adopts. Not what pages read: see plans.ts. */
export const shippedPlan = planJson as unknown as Plan;

/** Whether `value` is a time zone name the runtime knows, like "America/Toronto". */
export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** The calendar date at `now` in `timeZone`, as "YYYY-MM-DD". */
export function localDate(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
}

/** A real calendar day as "YYYY-MM-DD": not "2026-13-45", and not "2026-02-30", which Date rolls over to March 2. */
export function isDay(value: string): boolean {
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function allSessions(plan: Plan): Session[] {
  return plan.weeks.flatMap((week) => week.sessions);
}

export function sessionsOn(plan: Plan, day: string): Session[] {
  return allSessions(plan).filter((s) => s.date === day);
}

/** The first run on `day`, if the plan has one. */
export function runOn(plan: Plan, day: string): Run | undefined {
  return sessionsOn(plan, day).find((s): s is Run => s.kind === "run");
}

/** The first run after `day`, if the plan has one. */
export function nextRun(plan: Plan, day: string): Run | undefined {
  return allSessions(plan).find((s): s is Run => s.kind === "run" && s.date > day);
}

/** The race's goal pace in seconds per km. */
export function goalPace(plan: Plan): number {
  return Math.round(plan.race.goal_time_s / (plan.race.distance_m / 1000));
}
