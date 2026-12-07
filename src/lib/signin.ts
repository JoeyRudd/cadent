// Guards around signing in. Server-only.

/**
 * Where to go after signing in: the page the proxy interrupted, never another site. Only a path on this
 * site is allowed: not "//host" or "/\\host" (browsers read a backslash as a slash), and no control
 * characters (a tab or newline inside "//" is stripped by the browser, which makes it "//").
 */
export function destination(next: unknown): string {
  return typeof next === "string" && /^\/(?![/\\])/.test(next) && !/[\\\u0000-\u001f]/.test(next) ? next : "/";
}

// Sign-in calls Better Auth's API directly, which skips its rate limiter (that only guards its HTTP
// routes), so password guessing is slowed here: this many wrong tries, per email and per address, in this
// window. In memory, so it resets when the server restarts. The cost: someone can lock a known email out
// for the window by guessing wrong on purpose.
const WINDOW_MS = 15 * 60_000;
const MAX_TRIES = 10;
const MAX_KEYS = 5000;

const failures = new Map<string, number[]>();

function recent(key: string, now: number): number[] {
  const times = (failures.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (times.length > 0) failures.set(key, times);
  else failures.delete(key);
  return times;
}

/** Whether any of `keys` (an email, an address) has used up its wrong tries. */
export function tooManyTries(keys: string[], now = Date.now()): boolean {
  return keys.some((key) => recent(key, now).length >= MAX_TRIES);
}

/** Counts a wrong try against each key. */
export function recordFailure(keys: string[], now = Date.now()): void {
  // Bounded: someone cycling through made-up emails can't grow this without limit.
  if (failures.size > MAX_KEYS) failures.clear();
  for (const key of keys) failures.set(key, [...recent(key, now), now]);
}

/** Forgets the keys' wrong tries after a good sign-in. */
export function clearFailures(keys: string[]): void {
  for (const key of keys) failures.delete(key);
}
