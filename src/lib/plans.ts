// Each user's training plan, kept in the database. Server-only. Imported from a plan file (planfile.ts)
// in Settings; the first account starts with the plan the app shipped with (scope.ts). A user on the
// shipped plan keeps following it: when data/plan.json changes, their plan updates on its own.

import type { DatabaseSync } from "node:sqlite";

import { activitiesBetween, dbPath, readTable, writeTable } from "./activities";
import { checkPlan, historyRange } from "./check";
import { runOn, shippedPlan, type Plan, type Run } from "./plan";
import { parsePlan, type PlanResult } from "./planfile";
import type { RunDays } from "./rundays";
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

/** A plan with everything the user has saved over it, each keyed as its own module keeps it. `picks` are the shoes picked for runs to come, by planned date. */
export type Layers = {
  plan: Plan;
  runDays: RunDays;
  changes: Record<string, number>;
  moves: Record<string, string>;
  liftDays: Record<string, string | null>;
  picks: Record<string, string | null>;
  /** Whether it follows the shipped plan. Left out, it does if it is the shipped plan. */
  follows?: boolean;
};

const LAYERS = [
  TABLES.plans,
  TABLES.plan_follows,
  TABLES.moves,
  TABLES.changes,
  TABLES.lift_days,
  TABLES.run_days,
  TABLES.run_shoes,
  TABLES.previous_plans,
  TABLES.plan_drafts,
].join(";\n");

function readLayers(db: DatabaseSync, userId: string): Layers | undefined {
  /** The user's rows as key → value, or none before the table exists. */
  const rows = (table: string, key: string, value: string, where = "") => {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) return {};
    const found = db.prepare(`SELECT ${key} AS k, ${value} AS v FROM ${table} WHERE user_id = ? ${where}`).all(userId) as { k: string; v: unknown }[];
    return Object.fromEntries(found.map(({ k, v }) => [k, v]));
  };
  const plan = rows("plans", "user_id", "json")[userId];
  if (typeof plan !== "string") return undefined;
  const follows = rows("plan_follows", "user_id", "follows")[userId];
  const runDays = Object.entries(rows("run_days", "date", "run")).map(([date, run]) => [date, typeof run === "string" ? JSON.parse(run) : null]);
  return {
    plan: JSON.parse(plan) as Plan,
    runDays: Object.fromEntries(runDays) as RunDays,
    changes: rows("changes", "planned_date", "distance_m") as Layers["changes"],
    moves: rows("moves", "from_date", "to_date") as Layers["moves"],
    liftDays: rows("lift_days", "date", "name") as Layers["liftDays"],
    picks: rows("run_shoes", "date", "shoe_id", "AND planned = 1") as Layers["picks"],
    ...(follows !== undefined && { follows: follows === 1 }),
  };
}

/** The user's plan and everything saved over it, brought up to date with the shipped plan first if it follows it. */
export function savedLayers(userId: string, file = dbPath()): Layers | undefined {
  return getPlan(userId, file) && readTable("plans", undefined, (db) => readLayers(db, userId), file);
}

/** The plan the last replacePlan replaced, with everything that was saved over it, and when. */
export function previousLayers(userId: string, file = dbPath()): { layers: Layers; saved_at: string } | undefined {
  return readTable(
    "previous_plans",
    undefined,
    (db) => {
      const row = db.prepare("SELECT json, saved_at FROM previous_plans WHERE user_id = ?").get(userId) as { json: string; saved_at: string } | undefined;
      return row && { layers: JSON.parse(row.json) as Layers, saved_at: row.saved_at };
    },
    file,
  );
}

/**
 * Makes `next` the user's plan and everything saved over it, all or nothing, and keeps what it replaces so they
 * can go back (previousLayers). Shoes worn for runs already done aren't touched. With `dropDraft` the draft
 * goes too, having become the plan.
 */
export function replacePlan(userId: string, next: Layers, file = dbPath(), dropDraft = false): void {
  writeTable(
    LAYERS,
    (db) => {
      const now = new Date().toISOString();
      db.exec("BEGIN IMMEDIATE");
      try {
        const old = readLayers(db, userId);
        // The same again, as when an import is sent twice, leaves the one before it to go back to.
        const parts = (l: Layers) => JSON.stringify([l.plan, l.runDays, l.changes, l.moves, l.liftDays, l.picks]);
        if (old && parts(old) !== parts(next)) {
          db.prepare("INSERT OR REPLACE INTO previous_plans (user_id, json, saved_at) VALUES (?, ?, ?)").run(userId, JSON.stringify(old), now);
        }
        const json = JSON.stringify(next.plan);
        db.prepare("INSERT OR REPLACE INTO plans (user_id, json, updated_at) VALUES (?, ?, ?)").run(userId, json, now);
        db.prepare("INSERT OR REPLACE INTO plan_follows (user_id, follows) VALUES (?, ?)").run(userId, (next.follows ?? json === SHIPPED) ? 1 : 0);
        for (const table of ["moves", "changes", "lift_days", "run_days"]) db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
        // Pairs picked for runs to come; the ones worn for runs already done stay (settleShoes).
        db.prepare("DELETE FROM run_shoes WHERE user_id = ? AND planned = 1").run(userId);
        const add = (sql: string, rows: Record<string, string | number | null>) => {
          for (const [key, value] of Object.entries(rows)) db.prepare(sql).run(userId, key, value, now);
        };
        add("INSERT INTO moves (user_id, from_date, to_date, saved_at) VALUES (?, ?, ?, ?)", next.moves);
        add("INSERT INTO changes (user_id, planned_date, distance_m, saved_at) VALUES (?, ?, ?, ?)", next.changes);
        add("INSERT INTO lift_days (user_id, date, name, saved_at) VALUES (?, ?, ?, ?)", next.liftDays);
        add(
          "INSERT INTO run_days (user_id, date, run, saved_at) VALUES (?, ?, ?, ?)",
          Object.fromEntries(Object.entries(next.runDays).map(([date, run]) => [date, run && JSON.stringify(run)])),
        );
        for (const [date, shoe] of Object.entries(next.picks)) {
          db.prepare("INSERT INTO run_shoes (user_id, date, planned, shoe_id) VALUES (?, ?, 1, ?)").run(userId, date, shoe);
        }
        if (dropDraft) db.prepare("DELETE FROM plan_drafts WHERE user_id = ?").run(userId);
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
 * Makes `plan` the user's plan. Runs they moved and distances they changed are keyed to the old plan's days, so
 * they're cleared with it. It follows the shipped plan from now on only if it is the shipped plan. A draft is
 * applied with replacePlan instead, which keeps them (drafts.ts).
 */
export function savePlan(userId: string, plan: Plan, file = dbPath()): void {
  replacePlan(userId, { plan, runDays: {}, changes: {}, moves: {}, liftDays: {}, picks: {} }, file);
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
