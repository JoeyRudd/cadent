// One plan week (Monday to Sunday) with each day's planned runs next to what was recorded.
// Pure: the page passes in the plan, the activities and today's date.

import type { Activity } from "./activities";
import { isDay, type Lift, type Plan, type Run } from "./plan";

/** Within ±10% of the plan counts as on plan. */
export const TOLERANCE = 0.1;

export type DayStatus = "done" | "short" | "over" | "missed" | "upcoming" | "rest" | "extra";

/** Seconds per kilometre, rounded; null when there's no distance to divide by. */
export function paceOf(distance_m: number, duration_s: number): number | null {
  return distance_m > 0 ? Math.round(duration_s / (distance_m / 1000)) : null;
}

export type WeekDay = {
  date: string;
  runs: Run[];
  lifts: Lift[];
  planned_m: number;
  actual_m: number;
  /** Moving time of the day's recorded runs. */
  duration_s: number;
  /** Average pace of the day's runs, null when none were recorded. */
  pace_s_per_km: number | null;
  /** How many runs Garmin recorded that day. */
  recorded: number;
  /** How many strength sessions Garmin recorded that day, planned or not. */
  lifted: number;
  status: DayStatus;
};

export type Week = {
  index: number;
  cutback: boolean;
  start: string;
  end: string;
  days: WeekDay[];
  planned_m: number;
  actual_m: number;
  duration_s: number;
  pace_s_per_km: number | null;
  /** Planned runs, and how many of those days have a recorded run (a bonus run is not one). */
  runs_planned: number;
  runs_done: number;
  /** Planned lifts, and how many of them a Garmin strength session covers (any day of the week counts). */
  lifts_planned: number;
  lifts_done: number;
};

/** "2026-10-26" + 6 → "2026-11-01". */
export function addDays(day: string, n: number): string {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/** Garmin types: "running", "treadmill_running", "trail_running", … */
export function isRun(activity: Activity): boolean {
  return activity.type.includes("running");
}

/** Garmin's "strength_training". */
export function isLift(activity: Activity): boolean {
  return activity.type === "strength_training";
}

export function dayStatus(planned_m: number, actual_m: number, date: string, today: string): DayStatus {
  if (planned_m === 0) return actual_m > 0 ? "extra" : "rest";
  if (actual_m === 0) return date < today ? "missed" : "upcoming";
  // Today isn't over, so a partial distance isn't short yet.
  if (actual_m < planned_m * (1 - TOLERANCE)) return date < today ? "short" : "upcoming";
  if (actual_m > planned_m * (1 + TOLERANCE)) return "over";
  return "done";
}

function planWeek(plan: Plan, day: string) {
  return plan.weeks.find((w) => w.start <= day && day <= addDays(w.start, 6));
}

/** Monday to Sunday of the plan week containing `day`, or undefined outside the plan. */
export function weekBounds(plan: Plan, day: string): { start: string; end: string } | undefined {
  const week = planWeek(plan, day);
  return week && { start: week.start, end: addDays(week.start, 6) };
}

/** The plan week containing `day` (today by default), compared with `activities`, or undefined outside the plan. */
export function weekOf(plan: Plan, activities: Activity[], today: string, day = today): Week | undefined {
  const week = planWeek(plan, day);
  if (!week) return undefined;

  const days = Array.from({ length: 7 }, (_, i): WeekDay => {
    const date = addDays(week.start, i);
    const runs = week.sessions.filter((s): s is Run => s.kind === "run" && s.date === date);
    const lifts = week.sessions.filter((s): s is Lift => s.kind === "lift" && s.date === date);
    const planned_m = runs.reduce((sum, run) => sum + run.distance_m, 0);
    const recorded = activities.filter((a) => a.date === date && isRun(a));
    const actual_m = recorded.reduce((sum, a) => sum + a.distance_m, 0);
    const duration_s = recorded.reduce((sum, a) => sum + a.duration_s, 0);
    return {
      date,
      runs,
      lifts,
      planned_m,
      actual_m,
      duration_s,
      pace_s_per_km: paceOf(actual_m, duration_s),
      recorded: recorded.length,
      lifted: activities.filter((a) => a.date === date && isLift(a)).length,
      status: dayStatus(planned_m, actual_m, date, today),
    };
  });

  const actual_m = days.reduce((sum, d) => sum + d.actual_m, 0);
  const duration_s = days.reduce((sum, d) => sum + d.duration_s, 0);
  return {
    index: week.index,
    cutback: week.cutback,
    start: week.start,
    end: addDays(week.start, 6),
    days,
    planned_m: days.reduce((sum, d) => sum + d.planned_m, 0),
    actual_m,
    duration_s,
    pace_s_per_km: paceOf(actual_m, duration_s),
    runs_planned: days.reduce((sum, d) => sum + d.runs.length, 0),
    runs_done: days.filter((d) => d.runs.length > 0 && d.recorded > 0).length,
    ...liftsOf(days),
  };
}

function liftsOf(days: WeekDay[]): { lifts_planned: number; lifts_done: number } {
  const lifts_planned = days.reduce((n, d) => n + d.lifts.length, 0);
  return { lifts_planned, lifts_done: Math.min(lifts_planned, days.reduce((n, d) => n + d.lifted, 0)) };
}

/** The Monday of the calendar week containing `day`, inside the plan or not. */
export function mondayOf(day: string): string {
  return addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
}

/** The day a `?start=` search param asks for, or undefined when it's missing or not a real day. */
export function dayParam(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && isDay(value) ? value : undefined;
}

/** The starts of the plan weeks just before and after the week starting `start`, which may be outside the plan. */
export function neighbourWeeks(plan: Plan, start: string): { prev?: string; next?: string } {
  const starts = plan.weeks.map((w) => w.start).sort();
  return { prev: starts.findLast((s) => s < start), next: starts.find((s) => s > start) };
}

/** Every plan week's planned distance and what was run, for the strip of weeks across the plan. */
export function planTotals(
  plan: Plan,
  activities: Activity[],
): { index: number; start: string; cutback: boolean; planned_m: number; actual_m: number }[] {
  return plan.weeks.map((w) => {
    const end = addDays(w.start, 6);
    return {
      index: w.index,
      start: w.start,
      cutback: w.cutback,
      planned_m: w.sessions.reduce((sum, s) => sum + (s.kind === "run" ? s.distance_m : 0), 0),
      actual_m: activities
        .filter((a) => w.start <= a.date && a.date <= end && isRun(a))
        .reduce((sum, a) => sum + a.distance_m, 0),
    };
  });
}
