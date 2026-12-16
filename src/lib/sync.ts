// Runs the Garmin sync on demand: the same script host cron runs (docs/home-server.md), from the
// app's working directory. Server-only. In the container that is /app, next to sync/.

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { dbPath, readTable } from "./activities";

const run = promisify(execFile);

/** Garmin's API is slow; past this something is wrong (e.g. Garmin asking for an MFA code). */
export const TIMEOUT_MS = 120_000;

/** `uv` arguments that run the sync script; add the script's own flags after them. */
export const SCRIPT = ["run", "--no-dev", "--project", "sync", "python", "sync/cadent_sync.py"];

// Cron re-reads two weeks; a tap needs yesterday and today (about 7 Garmin requests, not 25). Both also fill
// any gap since the last stored activity, so a week without syncs still comes in.
const args = (userId: string) => [...SCRIPT, "--days", "1", "--wellness-days", "1", "--user", userId];

/**
 * The first day the safety rules count as planned rather than as run: today, or the day the last sync
 * finished if that's earlier, since runs after it aren't in yet. Before the first sync, every day counts as
 * planned. The sync's day is in UTC, which can make it a day early: the plan then stands in for that day.
 */
export function countedFrom(synced: string | undefined, today: string): string {
  const day = synced?.slice(0, 10) ?? "";
  return day < today ? day : today;
}

/** When the user's last sync finished (ISO time), or undefined before the first. */
export function lastSynced(userId: string, file = dbPath()): string | undefined {
  return readTable(
    "syncs",
    undefined,
    (db) => (db.prepare("SELECT synced_at FROM syncs WHERE user_id = ?").get(userId) as { synced_at: string } | undefined)?.synced_at,
    file,
  );
}

/** The script's exit code when there's no usable Garmin token (NOT_CONNECTED in cadent_sync.py). */
const NOT_CONNECTED = 3;

const running = new Map<string, Promise<string | undefined>>();

/**
 * Pulls the user's latest from Garmin; resolves to an error message, or undefined on success.
 * Joins that user's sync already running so taps never stack up Garmin requests.
 */
export function syncGarmin(userId: string): Promise<string | undefined> {
  let sync = running.get(userId);
  if (!sync) {
    sync = runSync(userId).finally(() => running.delete(userId));
    running.set(userId, sync);
  }
  return sync;
}

async function runSync(userId: string): Promise<string | undefined> {
  try {
    const sync = run("uv", args(userId), { timeout: TIMEOUT_MS });
    // No one can type an MFA code here: close stdin so a login prompt fails fast instead of waiting.
    sync.child.stdin?.end();
    await sync;
    return undefined;
  } catch (error) {
    console.error("Garmin sync failed", error);
    if ((error as { code?: unknown }).code === NOT_CONNECTED) return "Garmin isn't connected. Connect it in Settings.";
    return "Couldn't sync with Garmin. Try again later, or run the sync by hand.";
  }
}
