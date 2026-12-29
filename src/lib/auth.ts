// Accounts and sessions: Better Auth on Cadent's own SQLite file. Server-only.
// Created on first use, not at import, so a build never opens or creates the database.

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { betterAuth, type BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";
import { getMigrations } from "better-auth/db/migration";
import { nextCookies } from "better-auth/next-js";

import { accessOn } from "./access";
import { dbPath } from "./activities";
import { DEFAULT_PREFS } from "./format";
import { DEFAULT_TIME_ZONE, isTimeZone } from "./plan";
import { claimUnowned } from "./scope";

export const SIGNUP_CLOSED = "Sign-ups are closed on this Cadent. Ask whoever runs it to open them.";

export const BAD_TIME_ZONE = "That isn't a time zone Cadent knows, like America/Toronto.";

/**
 * Whether anyone may create an account with a password: `open` (CADENT_SIGNUP=open) or only while there's none
 * yet. Never open with Cloudflare Access on: nothing checks the email typed here, so someone could make an
 * account with a friend's, and still hold its password when the friend arrives through Access.
 */
export function signupAllowed(users: number, setting = process.env.CADENT_SIGNUP): boolean {
  return (setting === "open" && !accessOn()) || users === 0;
}

function userCount(db: DatabaseSync): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM user").get() as { n: number }).n;
}

async function create() {
  const file = dbPath();
  mkdirSync(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
  // timeout: wait out the sync's brief write lock instead of failing a sign-in.
  const db = new DatabaseSync(/*turbopackIgnore: true*/ file, { timeout: 5000 });
  const options = {
    database: db,
    emailAndPassword: { enabled: true },
    user: {
      additionalFields: {
        // Where the person's days start and end; the sync script reads it from this table too.
        timeZone: { type: "string", required: false, defaultValue: DEFAULT_TIME_ZONE },
        // How distances and runs are shown (format.ts); the session reader falls back to the defaults.
        units: { type: "string", required: false, defaultValue: DEFAULT_PREFS.units },
        measure: { type: "string", required: false, defaultValue: DEFAULT_PREFS.measure },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // A verified email comes only from Cloudflare Access (accountFor), whose allowlist already let them in.
            if (!user.emailVerified && !signupAllowed(userCount(db))) throw new APIError("FORBIDDEN", { message: SIGNUP_CLOSED });
            if (user.timeZone !== undefined && !(typeof user.timeZone === "string" && isTimeZone(user.timeZone))) {
              throw new APIError("BAD_REQUEST", { message: BAD_TIME_ZONE });
            }
          },
          // The first account adopts what was here before accounts (scope.ts); later ones find nothing to claim.
          after: async () => claimUnowned(db),
        },
      },
    },
    // Last, so server actions can set the session cookie.
    plugins: [nextCookies()],
  } satisfies BetterAuthOptions;
  // Before betterAuth(), which logs a schema error for tables a fresh database doesn't have yet.
  await (await getMigrations(options)).runMigrations();
  return { auth: betterAuth(options), db };
}

type Instance = Awaited<ReturnType<typeof create>>;

let ready: Promise<Instance> | undefined;

function instance(): Promise<Instance> {
  ready ??= create().catch((error) => {
    ready = undefined;
    throw error;
  });
  return ready;
}

export async function auth() {
  return (await instance()).auth;
}

/** The columns of Better Auth's `user` table that pages use, as stored. */
export type Account = { id: string; name: string; email: string; timeZone?: string | null; units?: string | null; measure?: string | null };

/** The account with an email Cloudflare Access verified, ignoring case, made on their first visit. It has no password. */
export async function accountFor(email: string): Promise<Account> {
  const { auth, db } = await instance();
  const find = () =>
    db
      .prepare('SELECT id, name, email, timeZone, units, measure FROM "user" WHERE lower(email) = lower(?) ORDER BY createdAt LIMIT 1')
      .get(email) as Account | undefined;
  const existing = find();
  if (existing) return existing;
  try {
    await (await auth.$context).internalAdapter.createUser({ email, name: email.split("@")[0], emailVerified: true }, { method: "cloudflare-access" });
  } catch (error) {
    // The phone asks for several things at once, so another request may have just made it.
    if (!find()) throw error;
  }
  return find()!;
}

/** Saves some of a user's own settings. By id, not by session: someone who came through Access has none. */
export async function saveAccount(userId: string, changes: Partial<Pick<Account, "timeZone" | "units" | "measure">>): Promise<void> {
  await (await (await auth()).$context).internalAdapter.updateUser(userId, changes);
}

/** The user's time zone, for callers that have only an id (the Claude connector). */
export async function timeZoneOf(userId: string): Promise<string> {
  const row = (await instance()).db.prepare('SELECT timeZone FROM "user" WHERE id = ?').get(userId) as { timeZone: string | null } | undefined;
  return row?.timeZone && isTimeZone(row.timeZone) ? row.timeZone : DEFAULT_TIME_ZONE;
}

/** Whether a new account can be created right now (for the sign-up page). */
export async function canSignUp(): Promise<boolean> {
  return signupAllowed(userCount((await instance()).db));
}
