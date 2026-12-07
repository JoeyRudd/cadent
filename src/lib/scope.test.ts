import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { checkInOn } from "./checkins";
import { shippedPlan } from "./plan";
import { getPlan } from "./plans";
import { TABLES, claimUnowned, ensureScoped, scopeToUsers, userTokensDir } from "./scope";

const dir = mkdtempSync(path.join(tmpdir(), "cadent-scope-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

/** A database as it was before accounts: one person's rows, keyed by date or Garmin id alone. */
function legacy(name: string): { file: string; db: DatabaseSync } {
  const file = path.join(dir, name);
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE activities (id TEXT PRIMARY KEY, date TEXT NOT NULL, type TEXT NOT NULL, distance_m INTEGER NOT NULL, duration_s INTEGER NOT NULL, avg_hr INTEGER);
    CREATE TABLE checkins (date TEXT PRIMARY KEY, effort INTEGER NOT NULL, pain INTEGER NOT NULL, saved_at TEXT NOT NULL);
    CREATE TABLE oauth_tokens (token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL, client_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
    INSERT INTO activities VALUES ('a1', '2026-10-27', 'running', 8000, 2800, 150);
    INSERT INTO checkins VALUES ('2026-10-27', 4, 0, '2026-10-27T10:00:00Z');
    INSERT INTO oauth_tokens VALUES ('h1', 'refresh', 'c1', 4102444800000);
  `);
  return { file, db };
}

const owners = (db: DatabaseSync, table: string) => (db.prepare(`SELECT DISTINCT user_id FROM ${table}`).all() as { user_id: string }[]).map((r) => r.user_id);

function addUsers(db: DatabaseSync, ...ids: string[]) {
  db.exec('CREATE TABLE IF NOT EXISTS "user" (id TEXT PRIMARY KEY, createdAt TEXT NOT NULL)');
  ids.forEach((id, i) => db.prepare('INSERT INTO "user" VALUES (?, ?)').run(id, `2026-11-0${i + 1}T00:00:00.000Z`));
}

describe("scopeToUsers", () => {
  it("rebuilds the one-user tables with every row unowned, and skips tables that don't exist", () => {
    const { db } = legacy("rebuild.db");
    scopeToUsers(db);
    expect(owners(db, "activities")).toEqual([""]);
    expect(db.prepare("SELECT id, distance_m FROM activities").all().map((r) => ({ ...r }))).toEqual([{ id: "a1", distance_m: 8000 }]);
    expect(owners(db, "checkins")).toEqual([""]);
    expect(owners(db, "oauth_tokens")).toEqual([""]);
    // wellness, details, moves... never existed here, so none were created.
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'wellness'").get()).toBeUndefined();
    db.close();
  });

  it("lets two users hold the same day once rebuilt, and does nothing the second time", () => {
    const { db } = legacy("twice.db");
    scopeToUsers(db);
    scopeToUsers(db);
    db.prepare("INSERT INTO checkins VALUES (?, ?, ?, ?, ?)").run("user-b", "2026-10-27", 9, 1, "2026-10-27T11:00:00Z");
    expect(db.prepare("SELECT COUNT(*) AS n FROM checkins").get()).toEqual({ n: 2 });
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%_legacy'").get()).toBeUndefined();
    db.close();
  });
});

describe("claimUnowned", () => {
  it("gives what predates accounts to the earliest account, and never takes from anyone later", () => {
    vi.stubEnv("GARMINTOKENS", path.join(dir, "claim-tokens"));
    const { db } = legacy("claim.db");
    scopeToUsers(db);
    claimUnowned(db); // no account yet: nothing to give it to
    expect(owners(db, "checkins")).toEqual([""]);

    addUsers(db, "first-user", "second-user");
    claimUnowned(db);
    expect(owners(db, "activities")).toEqual(["first-user"]);
    expect(owners(db, "checkins")).toEqual(["first-user"]);
    expect(owners(db, "oauth_tokens")).toEqual(["first-user"]);

    // A row the second user owns stays theirs on the next claim.
    db.prepare("INSERT INTO checkins VALUES (?, ?, ?, ?, ?)").run("second-user", "2026-10-28", 5, 0, "x");
    claimUnowned(db);
    expect(db.prepare("SELECT user_id FROM checkins WHERE date = '2026-10-28'").get()).toEqual({ user_id: "second-user" });
    db.close();
  });

  it("moves the Garmin token from before accounts into the claimer's folder, once", () => {
    const root = path.join(dir, "tokens");
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, "garmin_tokens.json"), "{}");
    writeFileSync(path.join(root, "account.json"), JSON.stringify({ name: "Joey Rudd" }));
    vi.stubEnv("GARMINTOKENS", root);

    const { db } = legacy("tokens.db");
    scopeToUsers(db);
    addUsers(db, "first-user", "second-user");
    claimUnowned(db);

    expect(JSON.parse(readFileSync(path.join(root, "first-user", "account.json"), "utf8"))).toEqual({ name: "Joey Rudd" });
    expect(existsSync(path.join(root, "garmin_tokens.json"))).toBe(false);
    expect(existsSync(path.join(root, "account.json"))).toBe(false);

    // Someone connecting Garmin later gets their own folder; a repeat claim leaves both be.
    mkdirSync(path.join(root, "second-user"));
    writeFileSync(path.join(root, "second-user", "account.json"), "{}");
    claimUnowned(db);
    expect(existsSync(path.join(root, "first-user", "account.json"))).toBe(true);
    expect(existsSync(path.join(root, "second-user", "account.json"))).toBe(true);
    db.close();
  });
});

describe("the first account's plan", () => {
  it("is the plan the app shipped with when there was data from before accounts", () => {
    vi.stubEnv("GARMINTOKENS", path.join(dir, "plan-tokens"));
    const { file, db } = legacy("seed.db");
    addUsers(db, "first-user", "second-user");
    scopeToUsers(db);
    claimUnowned(db);
    db.close();
    expect(getPlan("first-user", file)?.name).toBe(shippedPlan.name);
    expect(getPlan("second-user", file)).toBeUndefined();
  });

  it("is nothing on a fresh install, which has no past to adopt", () => {
    vi.stubEnv("GARMINTOKENS", path.join(dir, "fresh-tokens"));
    const file = path.join(dir, "fresh.db");
    const db = new DatabaseSync(file);
    addUsers(db, "first-user");
    scopeToUsers(db);
    claimUnowned(db);
    db.close();
    expect(getPlan("first-user", file)).toBeUndefined();
  });

  it("leaves a Garmin token folder alone when the database had nothing to adopt", () => {
    const root = path.join(dir, "bystander-tokens");
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, "account.json"), "{}");
    vi.stubEnv("GARMINTOKENS", root);
    const db = new DatabaseSync(path.join(dir, "empty-claim.db"));
    addUsers(db, "first-user");
    scopeToUsers(db);
    claimUnowned(db);
    db.close();
    expect(existsSync(path.join(root, "account.json"))).toBe(true);
    expect(existsSync(path.join(root, "first-user"))).toBe(false);
  });

  it("never replaces a plan the account already has", () => {
    vi.stubEnv("GARMINTOKENS", path.join(dir, "keep-tokens"));
    const { file, db } = legacy("keep.db");
    addUsers(db, "first-user");
    scopeToUsers(db);
    db.exec(TABLES.plans);
    db.prepare("INSERT INTO plans VALUES (?, ?, ?)").run("first-user", JSON.stringify({ ...shippedPlan, name: "Mine" }), "x");
    claimUnowned(db);
    db.close();
    expect(getPlan("first-user", file)?.name).toBe("Mine");
  });
});

describe("ensureScoped", () => {
  it("brings an old database up the first time it's read, so a user sees what was theirs before accounts", () => {
    vi.stubEnv("GARMINTOKENS", path.join(dir, "ensure-tokens"));
    const { file, db } = legacy("ensure.db");
    addUsers(db, "first-user");
    db.close();
    expect(checkInOn("first-user", "2026-10-27", file)).toEqual({ date: "2026-10-27", effort: 4, pain: false });
    expect(checkInOn("someone-else", "2026-10-27", file)).toBeUndefined();
  });

  it("leaves a file that doesn't exist yet to be created in the new shape", () => {
    const file = path.join(dir, "not-yet.db");
    ensureScoped(file);
    expect(existsSync(file)).toBe(false);
  });
});

describe("userTokensDir", () => {
  it("is a folder per user, and refuses an id that could leave the tokens folder", () => {
    vi.stubEnv("GARMINTOKENS", "/data/tokens");
    expect(userTokensDir("abc_DEF-123")).toBe("/data/tokens/abc_DEF-123");
    for (const bad of ["", "..", "../x", "a/b", "a b"]) expect(() => userTokensDir(bad)).toThrow();
  });
});
