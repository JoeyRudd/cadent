// Each user's training plan, kept in the database. Server-only. Imported from a plan file (planfile.ts)
// in Settings; the first account starts with the plan the app shipped with (scope.ts).

import { activitiesBetween, dbPath, readTable, writeTable } from "./activities";
import { checkPlan, historyRange } from "./check";
import type { Plan } from "./plan";
import { parsePlan, type PlanResult } from "./planfile";
import { TABLES } from "./scope";

/** What a tool or page says to someone who hasn't imported a plan yet. */
export const NO_PLAN = "There's no plan yet. Import one in Cadent's Settings.";

/** The user's plan, or undefined before they've imported one. */
export function getPlan(userId: string, file = dbPath()): Plan | undefined {
  return readTable(
    "plans",
    undefined,
    (db) => {
      const row = db.prepare("SELECT json FROM plans WHERE user_id = ?").get(userId) as { json: string } | undefined;
      return row && (JSON.parse(row.json) as Plan);
    },
    file,
  );
}

/**
 * Makes `plan` the user's plan. Runs they moved and distances Claude changed are keyed to the old plan's
 * days, so they're cleared with it, all or nothing.
 */
export function savePlan(userId: string, plan: Plan, file = dbPath()): void {
  writeTable(
    [TABLES.plans, TABLES.moves, TABLES.changes, TABLES.lift_days].join(";\n"),
    (db) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare(
          `INSERT INTO plans (user_id, json, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
        ).run(userId, JSON.stringify(plan), new Date().toISOString());
        db.prepare("DELETE FROM moves WHERE user_id = ?").run(userId);
        db.prepare("DELETE FROM changes WHERE user_id = ?").run(userId);
        db.prepare("DELETE FROM lift_days WHERE user_id = ?").run(userId);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    file,
  );
}

/** Checks a plan file's text and, if it's good, makes it the user's plan. Otherwise says what to fix. */
export function importPlan(userId: string, source: string, file = dbPath()): PlanResult {
  const parsed = parsePlan(source);
  if ("plan" in parsed) savePlan(userId, parsed.plan, file);
  return parsed;
}

/**
 * Like importPlan, for Claude: also refused when the new plan has a safety-rule error on a day from `today`
 * on that the current plan doesn't have, so a whole new plan can't carry what change_run_distance refuses.
 */
export function importCheckedPlan(userId: string, source: string, today: string, file = dbPath()): PlanResult {
  const parsed = parsePlan(source);
  if (!("plan" in parsed)) return parsed;
  const errors = (plan: Plan) => {
    const { from, to } = historyRange(plan);
    return checkPlan(plan, activitiesBetween(userId, from, to, file)).filter((f) => f.severity === "error" && f.day >= today);
  };
  const current = getPlan(userId, file);
  const before = new Set(current ? errors(current).map((f) => `${f.code} ${f.day}`) : []);
  const added = errors(parsed.plan).find((f) => !before.has(`${f.code} ${f.day}`));
  if (added) return { error: `${added.day}: ${added.message}` };
  savePlan(userId, parsed.plan, file);
  return parsed;
}
