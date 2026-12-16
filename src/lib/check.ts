// The plan check: every planned session against the safety rules, with Garmin runs as history: from the
// 30 days before the plan up to yesterday, so long runs to come are compared with what was actually run
// rather than with what was planned.

import type { Activity } from "./activities";
import { allSessions, type Plan } from "./plan";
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

/** Findings for the whole plan. `activities` may be any Garmin activities; only runs in historyRange count. */
export function checkPlan(plan: Plan, activities: Activity[], today: string): Finding[] {
  const { from, to } = historyRange(plan, today);
  return validate(allSessions(plan), activities.filter((a) => isRun(a) && a.date >= from && a.date <= to), today);
}
