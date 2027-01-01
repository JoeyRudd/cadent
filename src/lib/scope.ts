// Who each row belongs to. Before accounts every table held one person's data; now each row has a
// user_id and a composite key. The first account adopts what was already there (rows, Garmin token,
// Claude's connection). Server-only. The five tables the sync script writes are mirrored in
// sync/cadent_sync.py; keep the two in step.

import { existsSync, mkdirSync, readdirSync, renameSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { shippedPlan } from "./plan";

/** Rows with this user_id predate accounts, until the first account claims them. */
const UNOWNED = "";

/** CREATE TABLE for each table that holds one user's data, in its current shape. */
export const TABLES = {
  activities: `CREATE TABLE IF NOT EXISTS activities (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  date TEXT NOT NULL,
  type TEXT NOT NULL,
  distance_m INTEGER NOT NULL,
  duration_s INTEGER NOT NULL,
  avg_hr INTEGER,
  PRIMARY KEY (user_id, id)
)`,
  wellness: `CREATE TABLE IF NOT EXISTS wellness (
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  hrv_ms INTEGER,
  hrv_week_ms INTEGER,
  hrv_status TEXT,
  sleep_s INTEGER,
  rhr INTEGER,
  hrv_low_ms INTEGER,
  hrv_high_ms INTEGER,
  PRIMARY KEY (user_id, date)
)`,
  nights: `CREATE TABLE IF NOT EXISTS nights (
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  start_s INTEGER NOT NULL,
  end_s INTEGER NOT NULL,
  stages TEXT NOT NULL,
  hr TEXT NOT NULL,
  hrv TEXT NOT NULL,
  PRIMARY KEY (user_id, date)
)`,
  details: `CREATE TABLE IF NOT EXISTS details (
  user_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  laps TEXT NOT NULL,
  points TEXT NOT NULL,
  route TEXT,
  PRIMARY KEY (user_id, activity_id)
)`,
  syncs: `CREATE TABLE IF NOT EXISTS syncs (
  user_id TEXT PRIMARY KEY,
  synced_at TEXT NOT NULL
)`,
  checkins: `CREATE TABLE IF NOT EXISTS checkins (
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  effort INTEGER NOT NULL CHECK (effort BETWEEN 1 AND 10),
  pain INTEGER NOT NULL CHECK (pain IN (0, 1)),
  saved_at TEXT NOT NULL,
  PRIMARY KEY (user_id, date)
)`,
  moves: `CREATE TABLE IF NOT EXISTS moves (
  user_id TEXT NOT NULL,
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  PRIMARY KEY (user_id, from_date)
)`,
  changes: `CREATE TABLE IF NOT EXISTS changes (
  user_id TEXT NOT NULL,
  planned_date TEXT NOT NULL,
  distance_m INTEGER NOT NULL,
  saved_at TEXT NOT NULL,
  PRIMARY KEY (user_id, planned_date)
)`,
  lift_days: `CREATE TABLE IF NOT EXISTS lift_days (
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  name TEXT,
  saved_at TEXT NOT NULL,
  PRIMARY KEY (user_id, date)
)`,
  run_days: `CREATE TABLE IF NOT EXISTS run_days (
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  run TEXT,
  saved_at TEXT NOT NULL,
  PRIMARY KEY (user_id, date)
)`,
  plan_follows: `CREATE TABLE IF NOT EXISTS plan_follows (
  user_id TEXT PRIMARY KEY,
  follows INTEGER NOT NULL CHECK (follows IN (0, 1))
)`,
  plans: `CREATE TABLE IF NOT EXISTS plans (
  user_id TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`,
  plan_drafts: `CREATE TABLE IF NOT EXISTS plan_drafts (
  user_id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  json TEXT NOT NULL,
  base TEXT,
  clashes TEXT NOT NULL,
  saved_at TEXT NOT NULL
)`,
  previous_plans: `CREATE TABLE IF NOT EXISTS previous_plans (
  user_id TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  saved_at TEXT NOT NULL
)`,
  shoes: `CREATE TABLE IF NOT EXISTS shoes (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  start_m INTEGER NOT NULL,
  start_s INTEGER NOT NULL,
  retired INTEGER NOT NULL CHECK (retired IN (0, 1)),
  added_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
)`,
  usual_shoes: `CREATE TABLE IF NOT EXISTS usual_shoes (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  from_date TEXT NOT NULL,
  shoe_id TEXT,
  PRIMARY KEY (user_id, kind, from_date)
)`,
  run_shoes: `CREATE TABLE IF NOT EXISTS run_shoes (
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  planned INTEGER NOT NULL CHECK (planned IN (0, 1)),
  shoe_id TEXT,
  PRIMARY KEY (user_id, date, planned)
)`,
  oauth_codes: `CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL
)`,
  oauth_tokens: `CREATE TABLE IF NOT EXISTS oauth_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
  client_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
)`,
  oauth_spent: `CREATE TABLE IF NOT EXISTS oauth_spent (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
)`,
} as const;

function columns(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
}

/** Rebuilds each table that still has the one-user shape, its rows left unowned. Tables that don't exist yet are skipped. */
export function scopeToUsers(db: DatabaseSync): void {
  const old = (table: string) => {
    const have = columns(db, table);
    return have.length > 0 && !have.includes("user_id") ? have : undefined;
  };
  for (const [table, schema] of Object.entries(TABLES)) {
    if (!old(table)) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      // Looked at again inside the lock: another process may have rebuilt it while this one waited, and
      // rebuilding the rebuilt table would hand every row back to nobody.
      const have = old(table);
      if (!have) {
        db.exec("COMMIT");
        continue;
      }
      const names = have.join(", ");
      db.exec(`ALTER TABLE ${table} RENAME TO ${table}_legacy`);
      db.exec(schema);
      db.exec(`INSERT INTO ${table} (user_id, ${names}) SELECT '${UNOWNED}', ${names} FROM ${table}_legacy`);
      db.exec(`DROP TABLE ${table}_legacy`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

/** Where the Garmin tokens live: one folder per user inside it. */
function tokensRoot(): string {
  // `||`, not `??`: .env leaves GARMINTOKENS empty to mean the default.
  const dir = process.env.GARMINTOKENS || "~/.garminconnect";
  return dir.replace(/^~(?=\/|$)/, os.homedir());
}

/** One user's Garmin token folder. The id becomes part of a path, so anything but Better Auth's id characters is refused (the same pattern as tokens_dir in cadent_sync.py: keep them in step). */
export function userTokensDir(userId: string): string {
  if (!/^[\w-]+$/.test(userId)) throw new Error("Not a user id.");
  return path.join(tokensRoot(), userId);
}

/** The token folder from before accounts held the files directly: moved into the claiming user's folder. */
function moveLegacyTokens(userId: string): void {
  const root = tokensRoot();
  if (!existsSync(/*turbopackIgnore: true*/ path.join(root, "account.json"))) return;
  const dest = userTokensDir(userId);
  mkdirSync(/*turbopackIgnore: true*/ dest, { recursive: true, mode: 0o700 });
  for (const entry of readdirSync(/*turbopackIgnore: true*/ root, { withFileTypes: true })) {
    if (entry.isFile()) renameSync(/*turbopackIgnore: true*/ path.join(root, entry.name), path.join(dest, entry.name));
  }
}

/**
 * Gives everything that predates accounts to the earliest account (the person who ran Cadent before
 * there were any), once there is one, along with the plan the app shipped with: that was the plan they
 * were following. A fresh install has nothing to adopt, so its first account starts with no plan.
 * Safe to repeat: after the first time nothing is unowned.
 */
export function claimUnowned(db: DatabaseSync): void {
  if (columns(db, "user").length === 0) return;
  const owner = db.prepare('SELECT id FROM "user" ORDER BY createdAt, id LIMIT 1').get() as { id: string } | undefined;
  if (!owner) return;
  let adopted = false;
  for (const table of Object.keys(TABLES)) {
    if (columns(db, table).includes("user_id")) {
      // The UPDATE on the left, so it runs for every table even once something has been adopted.
      adopted = Number(db.prepare(`UPDATE ${table} SET user_id = ? WHERE user_id = ?`).run(owner.id, UNOWNED).changes) > 0 || adopted;
    }
  }
  if (!adopted) return;
  // Only with rows from this database: the token folder is found by a path of its own, so a scratch or
  // empty database must not carry someone else's Garmin token off to its first account.
  moveLegacyTokens(owner.id);
  db.exec(TABLES.plans);
  db.prepare("INSERT OR IGNORE INTO plans (user_id, json, updated_at) VALUES (?, ?, ?)").run(
    owner.id,
    JSON.stringify(shippedPlan),
    new Date().toISOString(),
  );
}

/** Columns added to a table since it was first made, with their type: a table from before gets them. Mirrored in WELLNESS_ADDED and add_route in sync/cadent_sync.py. */
const ADDED: Record<string, Record<string, string>> = {
  wellness: { hrv_low_ms: "INTEGER", hrv_high_ms: "INTEGER" },
  details: { route: "TEXT" },
};

/** Adds the ADDED columns an existing table lacks. */
export function addColumns(db: DatabaseSync): void {
  for (const [table, added] of Object.entries(ADDED)) {
    const have = columns(db, table);
    if (have.length === 0) continue;
    for (const [name, type] of Object.entries(added)) {
      if (!have.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
  }
}

const checked = new Set<string>();

/** Rebuilds an existing `file` in the per-user shape, and lets the first account claim what's in it, the first time it's touched in this process. A file that doesn't exist yet is skipped: it's created in that shape. */
export function ensureScoped(file: string): void {
  if (checked.has(file) || !existsSync(/*turbopackIgnore: true*/ file)) return;
  const db = new DatabaseSync(/*turbopackIgnore: true*/ file, { timeout: 5000 });
  try {
    scopeToUsers(db);
    addColumns(db);
    claimUnowned(db);
  } finally {
    db.close();
  }
  checked.add(file);
}
