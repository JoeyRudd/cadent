// Lift days marked from the Week screen: a lift added to a day, or a plan lift taken off one.
// plan.json stays as written; pages read the plan through withLifts. Server-only for the database parts.

import { dbPath, readTable, writeTable, type Activity } from "./activities";
import type { Lift, Plan } from "./plan";
import { TABLES } from "./scope";
import { addDays, isLift } from "./week";

/** The kinds of lift a day can be marked with, named as in plan.json. "Full body" keeps the plan's rest-day rules counting it. */
export const LIFT_NAMES = ["Full body", "Upper", "Legs"] as const;

/** The kind a lift's name is, for a plan lift named after one ("Upper (light)" is Upper, "Full-body A" Full body). */
export function liftKind(name: string): string | undefined {
  return LIFT_NAMES.find((kind) => name.replace("-", " ").startsWith(kind));
}

/** Day → its lift's name, or null for a day marked as no lift. */
export type LiftDays = Record<string, string | null>;

/** The plan with each marked day's lifts replaced by the marked one, or by none. A day outside the plan is ignored. */
export function withLifts(plan: Plan, days: LiftDays): Plan {
  if (Object.keys(days).length === 0) return plan;
  return {
    ...plan,
    weeks: plan.weeks.map((week) => {
      const end = addDays(week.start, 6);
      const marked = Object.entries(days).filter(([date]) => week.start <= date && date <= end);
      if (marked.length === 0) return week;
      const added = marked.flatMap(([date, name]): Lift[] => (name ? [{ date, kind: "lift", name }] : []));
      return {
        ...week,
        sessions: [...week.sessions.filter((s) => s.kind !== "lift" || days[s.date] === undefined), ...added].sort((a, b) =>
          a.date.localeCompare(b.date),
        ),
      };
    }),
  };
}

/**
 * Lift days that line the plan up with the strength sessions Garmin recorded, as autoMoves (moves.ts) does
 * for runs: a day with a strength session and no lift planned takes the earliest lift of its week not yet
 * done, which comes off its own day. Weeks after today are left as planned.
 */
export function autoLifts(plan: Plan, activities: Activity[], today: string): LiftDays {
  const days: LiftDays = {};
  for (const week of plan.weeks) {
    if (week.start > today) break;
    const end = addDays(week.start, 6);
    const lifted = [...new Set(activities.filter((a) => isLift(a) && week.start <= a.date && a.date <= end).map((a) => a.date))].sort();
    const lifts = week.sessions.filter((s): s is Lift => s.kind === "lift");
    const todo = lifts.filter((l) => !lifted.includes(l.date));
    for (const day of lifted) {
      if (lifts.some((l) => l.date === day)) continue;
      const lift = todo.shift();
      if (!lift) break;
      days[lift.date] = null;
      days[day] = lift.name;
    }
  }
  return days;
}

/** Every day the user marked. A missing file or table means nothing is marked. */
export function savedLiftDays(userId: string, file = dbPath()): LiftDays {
  return readTable(
    "lift_days",
    {},
    (db) => {
      const rows = db.prepare("SELECT date, name FROM lift_days WHERE user_id = ?").all(userId) as { date: string; name: string | null }[];
      return Object.fromEntries(rows.map((r) => [r.date, r.name]));
    },
    file,
  );
}

/**
 * Marks `date` with a lift called `name`, or with null as no lift. `plannedName` is the plan's own lift
 * that day, if any: marking the day back to it deletes the row, so the plan as written shows again.
 * Creates the file and table on first use.
 */
export function saveLiftDay(
  userId: string,
  date: string,
  name: string | null,
  plannedName: string | null = null,
  file = dbPath(),
): void {
  writeTable(
    TABLES.lift_days,
    (db) => {
      if (name === plannedName) {
        db.prepare("DELETE FROM lift_days WHERE user_id = ? AND date = ?").run(userId, date);
      } else {
        db.prepare(
          `INSERT INTO lift_days (user_id, date, name, saved_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, date) DO UPDATE SET name = excluded.name, saved_at = excluded.saved_at`,
        ).run(userId, date, name, new Date().toISOString());
      }
    },
    file,
  );
}
