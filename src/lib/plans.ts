// Each user's training plan, kept in the database. Server-only. Imported from a plan file (planfile.ts)
// in Settings; the first account starts with the plan the app shipped with (scope.ts). A user on the
// shipped plan keeps following it: when data/plan.json changes, their plan updates on its own.

import { activitiesBetween, dbPath, readTable, writeTable } from "./activities";
import { checkPlan, historyRange } from "./check";
import { runOn, shippedPlan, type Plan, type Run } from "./plan";
import { parsePlan, type PlanResult } from "./planfile";
import { TABLES } from "./scope";
import { countedFrom, lastSynced } from "./sync";

/** What a tool or page says to someone who hasn't imported a plan yet. */
export const NO_PLAN = "There's no plan yet. Import one in Cadent's Settings.";

// data/plan.json as an import would read it, so it compares equal to the same file imported in Settings.
const SHIPPED = JSON.stringify((parsePlan(JSON.stringify(shippedPlan)) as { plan: Plan }).plan);

/**
 * The user's plan, or undefined before they've imported one. One that follows the shipped plan is brought
 * up to date with it first. Whether it follows is saved with each import; with nothing saved, as for a
 * plan adopted before that was kept, it follows if it has the shipped plan's name.
 */
export function getPlan(userId: string, file = dbPath()): Plan | undefined {
  const row = readTable(
    "plans",
    undefined,
    (db) => {
      const plan = db.prepare("SELECT json FROM plans WHERE user_id = ?").get(userId) as { json: string } | undefined;
      const kept = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'plan_follows'").get();
      const follow = kept && (db.prepare("SELECT follows FROM plan_follows WHERE user_id = ?").get(userId) as { follows: number } | undefined);
      return plan && { json: plan.json, follows: follow ? follow.follows === 1 : undefined };
    },
    file,
  );
  if (!row) return undefined;
  const plan = JSON.parse(row.json) as Plan;
  if (row.json === SHIPPED || !(row.follows ?? plan.name === shippedPlan.name)) return plan;
  followShipped(userId, plan, file);
  return JSON.parse(SHIPPED) as Plan;
}

/**
 * Updates a plan that follows the shipped one to the shipped plan now. Moved runs and lift days stay:
 * they're the runner's own and keyed by day. A distance Claude changed stays only where the run on that
 * day is the same in both plans, since it was checked against the old one. So does a run added, edited or deleted:
 * where the plan itself changed that day, the plan wins.
 */
function followShipped(userId: string, old: Plan, file: string): void {
  const next = JSON.parse(SHIPPED) as Plan;
  const same = (day: string) => JSON.stringify(runOn(old, day)) === JSON.stringify(runOn(next, day));
  writeTable(
    [TABLES.plans, TABLES.plan_follows, TABLES.changes, TABLES.run_days, TABLES.moves].join(";\n"),
    (db) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("UPDATE plans SET json = ?, updated_at = ? WHERE user_id = ?").run(SHIPPED, new Date().toISOString(), userId);
        db.prepare("INSERT INTO plan_follows (user_id, follows) VALUES (?, 1) ON CONFLICT(user_id) DO UPDATE SET follows = 1").run(userId);
        const changed = db.prepare("SELECT planned_date FROM changes WHERE user_id = ?").all(userId) as { planned_date: string }[];
        for (const { planned_date } of changed.filter((c) => !same(c.planned_date))) {
          db.prepare("DELETE FROM changes WHERE user_id = ? AND planned_date = ?").run(userId, planned_date);
        }
        const edited = db.prepare("SELECT date, run FROM run_days WHERE user_id = ?").all(userId) as { date: string; run: string | null }[];
        for (const { date, run } of edited.filter((d) => !same(d.date))) {
          db.prepare("DELETE FROM run_days WHERE user_id = ? AND date = ?").run(userId, date);
          // An added run's move was its own: the plan's new run stays where the plan puts it. An edited run's was the plan's run's.
          if (run !== null && !(JSON.parse(run) as Run).edited) db.prepare("DELETE FROM moves WHERE user_id = ? AND from_date = ?").run(userId, date);
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    file,
  );
}

/**
 * Makes `plan` the user's plan. Runs they moved and distances Claude changed are keyed to the old plan's
 * days, so they're cleared with it, all or nothing. It follows the shipped plan from now on only if it is
 * the shipped plan.
 */
export function savePlan(userId: string, plan: Plan, file = dbPath()): void {
  writeTable(
    [TABLES.plans, TABLES.plan_follows, TABLES.moves, TABLES.changes, TABLES.lift_days, TABLES.run_days, TABLES.run_shoes].join(";\n"),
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
        db.prepare("DELETE FROM run_days WHERE user_id = ?").run(userId);
        // Pairs picked for runs to come; the ones worn for runs already done stay (settleShoes).
        db.prepare("DELETE FROM run_shoes WHERE user_id = ? AND planned = 1").run(userId);
        db.prepare(
          "INSERT INTO plan_follows (user_id, follows) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET follows = excluded.follows",
        ).run(userId, JSON.stringify(plan) === SHIPPED ? 1 : 0);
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
  const counted = countedFrom(lastSynced(userId, file), today);
  const errors = (plan: Plan) => {
    const { from, to } = historyRange(plan, counted);
    return checkPlan(plan, activitiesBetween(userId, from, to, file), today, counted).filter((f) => f.severity === "error" && f.day >= today);
  };
  const current = getPlan(userId, file);
  const before = new Set(current ? errors(current).map((f) => `${f.code} ${f.day}`) : []);
  const added = errors(parsed.plan).find((f) => !before.has(`${f.code} ${f.day}`));
  if (added) return { error: `${added.day}: ${added.message}` };
  savePlan(userId, parsed.plan, file);
  return parsed;
}
