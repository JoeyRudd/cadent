// The plan check: every planned session against the safety rules, with Garmin runs as history: from the
// 30 days before the plan up to yesterday, so long runs to come are compared with what was actually run
// rather than with what was planned.

import type { Activity } from "./activities";
import { allSessions, sessionsOn, type Plan } from "./plan";
import { validate, WINDOW_DAYS, type Finding } from "./rules";
import { addDays, isRun } from "./week";

/**
 * The days of Garmin history the rules look at: from WINDOW_DAYS before the plan starts to the day before
 * it, or to yesterday once the plan is under way.
 */
export function historyRange(plan: Plan, today: string): { from: string; to: string } {
  const start = plan.weeks[0].start;
  return { from: addDays(start, -WINDOW_DAYS), to: addDays(today > start ? today : start, -1) };
}

/**
 * Findings for the whole plan. `activities` may be any Garmin activities; only runs in historyRange count.
 * `from`, the first day not yet synced (countedFrom in sync.ts), ends the history if it's before today.
 */
export function checkPlan(plan: Plan, activities: Activity[], today: string, from = today): Finding[] {
  const range = historyRange(plan, from);
  const ran = activities.filter((a) => isRun(a) && a.date >= range.from && a.date <= range.to);
  return validate(allSessions(plan), ran, today, from);
}

/**
 * What the rules say about `after` that they didn't about `before`, or everything with no `before`: findings
 * that weren't there, and errors that were, on a day whose run is now longer. The errors among them are what
 * an edit is refused for.
 */
export function newFindings(before: Plan | undefined, after: Plan, activities: Activity[], today: string, from = today): Finding[] {
  const key = (f: Finding) => `${f.severity} ${f.code} ${f.day}`;
  const had = new Set(before && checkPlan(before, activities, today, from).map(key));
  const longest = (plan: Plan | undefined, day: string) =>
    Math.max(0, ...(plan ? sessionsOn(plan, day) : []).map((s) => (s.kind === "run" ? s.distance_m : 0)));
  return checkPlan(after, activities, today, from).filter(
    (f) => !had.has(key(f)) || (f.severity === "error" && longest(after, f.day) > longest(before, f.day)),
  );
}
