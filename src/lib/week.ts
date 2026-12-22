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
  /** Planned time: each run's target time, or for a run that goes by distance an estimate (plannedTime). */
  planned_s: number;
  actual_m: number;
  /** Moving time of the day's recorded runs. */
  duration_s: number;
  /** Average pace of the day's runs, null when none were recorded. */
  pace_s_per_km: number | null;
  /** How many runs Garmin recorded that day. */
  recorded: number;
  /** How many strength sessions Garmin recorded that day, planned or not. A planned lift done the next day counts here instead. */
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
  planned_s: number;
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

/** Pace for estimating a distance run's time: 6:30 /km, the plan's easy pace. */
export const ESTIMATE_PACE_S_PER_KM = 390;

/** A run's time: its target, or for a run that goes by distance, the distance at its target pace (or ESTIMATE_PACE_S_PER_KM). */
export function plannedTime(run: Run): number {
  if (run.duration_s !== undefined) return run.duration_s;
  const pace = run.pace_s_per_km;
  const perKm = pace === undefined ? ESTIMATE_PACE_S_PER_KM : typeof pace === "number" ? pace : (pace[0] + pace[1]) / 2;
  return Math.round((run.distance_m / 1000) * perKm);
}

/** Whether a day's runs all go by time, so the day is judged on time (statusOf). */
export function byTime(runs: Run[]): boolean {
  return runs.length > 0 && runs.every((r) => r.duration_s !== undefined);
}

/**
 * How a day went. A day whose runs all go by time is judged on moving time ("if you're slow, cover less
 * ground rather than adding minutes"), any other on distance.
 */
export function statusOf(runs: Run[], actual: { distance_m: number; duration_s: number }, date: string, today: string): DayStatus {
  if (byTime(runs)) return dayStatus(runs.reduce((sum, r) => sum + r.duration_s!, 0), actual.duration_s, date, today);
  return dayStatus(runs.reduce((sum, r) => sum + r.distance_m, 0), actual.distance_m, date, today);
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
      planned_s: runs.reduce((sum, run) => sum + plannedTime(run), 0),
      actual_m,
      duration_s,
      pace_s_per_km: paceOf(actual_m, duration_s),
      recorded: recorded.length,
      lifted: activities.filter((a) => a.date === date && isLift(a)).length,
      status: statusOf(runs, { distance_m: actual_m, duration_s }, date, today),
    };
  });

  // A planned lift done a day late, on a day with no lift of its own, counts on its planned day, as a run done late does.
  for (const [i, day] of days.slice(0, 6).entries()) {
    const after = days[i + 1];
    if (day.lifts.length > day.lifted && after.lifts.length === 0 && after.lifted > 0) {
      day.lifted += 1;
      after.lifted -= 1;
    }
  }

  const actual_m = days.reduce((sum, d) => sum + d.actual_m, 0);
  const duration_s = days.reduce((sum, d) => sum + d.duration_s, 0);
  return {
    index: week.index,
    cutback: week.cutback,
    start: week.start,
    end: addDays(week.start, 6),
    days,
    planned_m: days.reduce((sum, d) => sum + d.planned_m, 0),
    planned_s: days.reduce((sum, d) => sum + d.planned_s, 0),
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

/** Weeks the week chart shows, and how many of them come before the one being looked at. */
const CHART_WEEKS = 12;
const CHART_BEFORE = 9;

/** The weeks around the one starting `start` for the week chart: what was run in weeks gone by, what's planned from `thisWeek` on. */
export function chartWeeks(
  plan: Plan,
  activities: Activity[],
  start: string,
  thisWeek: string,
): { start: string; distance_m: number; planned: boolean }[] {
  const at = plan.weeks.findIndex((w) => w.start === start);
  const from = Math.max(0, Math.min(at - CHART_BEFORE, plan.weeks.length - CHART_WEEKS));
  const shown = { ...plan, weeks: plan.weeks.slice(from, from + CHART_WEEKS) };
  return planTotals(shown, activities).map((w) => {
    const planned = w.start >= thisWeek;
    return { start: w.start, distance_m: planned ? w.planned_m : w.actual_m, planned };
  });
}

/** Round gridlines from zero to a little over `max`, so the chart fits whoever is running: 18 → 0, 10, 20; 48 → 0, 20, 40, 60. */
export function gridFromZero(max: number): number[] {
  const scales = [5, 10, 20, 25, 50, 100].flatMap((step) => [2, 3, 4].map((n) => ({ step, n })));
  const fits = scales.filter(({ step, n }) => step * n >= max * 1.05);
  const { step, n } = fits.reduce((a, b) => (b.step * b.n < a.step * a.n || (b.step * b.n === a.step * a.n && b.n < a.n) ? b : a), fits[0] ?? { step: 100, n: 4 });
  return Array.from({ length: n + 1 }, (_, i) => i * step);
}
