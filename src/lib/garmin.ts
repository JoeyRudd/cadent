// Connects Cadent to Garmin from Settings. Server-only. The password goes from the form to the sync
// script's stdin once and is never stored: only the token Garmin hands back is saved (DECISIONS.md).

import { execFile, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

import { userTokensDir } from "./scope";
import { SCRIPT, TIMEOUT_MS } from "./sync";

export type ConnectState = { step?: "mfa"; connected?: boolean; error?: string };

export type Login = { email: string; password: string } | { code: string };

/** How long a login waits for its MFA code before it's dropped. */
const MFA_MS = 5 * 60_000;

const RESULTS: Record<string, ConnectState> = {
  connected: { connected: true },
  "bad-login": { error: "Garmin didn't accept that email, password or code." },
  "too-many": { error: "Garmin has paused logins after too many tries. Wait a few minutes, then try again." },
};

type Pending = { child: ChildProcessWithoutNullStreams; lines: AsyncIterator<string>; timer?: NodeJS.Timeout };

/** Logins Garmin is holding open for their MFA code, by user: each user has at most one. */
const waiting = new Map<string, Pending>();
const busy = new Set<string>();

/**
 * The user's connected Garmin account, or undefined when there's none. The script owns account.json
 * (ACCOUNT_FILE in cadent_sync.py): written after connecting or a sync that signs in, deleted when Garmin
 * rejects the token, so the app never needs the library's token file name.
 */
export function garminAccount(userId: string, dir = userTokensDir(userId)): { name?: string } | undefined {
  try {
    return JSON.parse(readFileSync(/*turbopackIgnore: true*/ path.join(dir, "account.json"), "utf8"));
  } catch {
    return undefined;
  }
}

/** Deletes the user's saved token, so Cadent can't reach their Garmin until it's connected again. Returns an error message on failure. */
export async function disconnectGarmin(userId: string): Promise<string | undefined> {
  try {
    await promisify(execFile)("uv", [...SCRIPT, "--disconnect", "--user", userId], { timeout: TIMEOUT_MS });
  } catch (error) {
    console.error("Garmin disconnect failed", error);
    return "Couldn't disconnect Garmin. Try again in a moment.";
  }
}

/** Starts a login with email and password, or finishes one with its MFA code. Never logs what was typed. */
export async function connectGarmin(userId: string, login: Login): Promise<ConnectState> {
  if (busy.has(userId)) return { error: "Still connecting to Garmin." };
  busy.add(userId);
  try {
    let pending: Pending | undefined;
    if ("code" in login) {
      pending = takeWaiting(userId);
      if (!pending) return { error: "That code timed out. Enter your email and password again." };
      pending.child.stdin.end(`${login.code}\n`);
    } else {
      pending = startLogin(userId, login);
    }

    const reply = await nextLine(pending);
    if (reply === "mfa") {
      pending.timer = setTimeout(() => takeWaiting(userId)?.child.kill(), MFA_MS);
      waiting.set(userId, pending);
      return { step: "mfa" };
    }
    pending.child.kill();
    return RESULTS[reply ?? ""] ?? { error: "Couldn't reach Garmin. Try again in a moment." };
  } finally {
    busy.delete(userId);
  }
}

function startLogin(userId: string, login: { email: string; password: string }): Pending {
  takeWaiting(userId)?.child.kill();
  // stdin, not argv or env: other processes on the machine can read those. The user id isn't a secret.
  const child = spawn("uv", [...SCRIPT, "--connect", "--user", userId], { stdio: "pipe" });
  child.on("error", (error) => console.error("Garmin connect failed to start", error));
  // Drained but never logged: a traceback could include what was typed.
  child.stderr.resume();
  // A script that already exited closes the pipe; that's reported as no reply, not a crash.
  child.stdin.on("error", () => {});
  // Only these two fields, whatever else the caller's object holds.
  child.stdin.write(`${JSON.stringify({ email: login.email, password: login.password })}\n`);
  return { child, lines: createInterface({ input: child.stdout })[Symbol.asyncIterator]() };
}

function takeWaiting(userId: string): Pending | undefined {
  const pending = waiting.get(userId);
  waiting.delete(userId);
  clearTimeout(pending?.timer);
  return pending;
}

/** The script's next line, or undefined once it exits or takes as long as a sync may. */
async function nextLine({ child, lines }: Pending): Promise<string | undefined> {
  const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
  try {
    const { value, done } = await lines.next();
    return done ? undefined : value;
  } finally {
    clearTimeout(timer);
  }
}
