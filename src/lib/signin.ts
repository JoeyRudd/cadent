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
// routes, which Cadent doesn't serve), so password guessing is slowed here: this many tries, per email and
// per address, in this window. In memory, so it resets when the server restarts. The cost: someone can
// lock a known email out for the window by guessing wrong on purpose.
const WINDOW_MS = 15 * 60_000;
const MAX_TRIES = 10;
const MAX_KEYS = 5000;

const tries = new Map<string, number[]>();

function recent(key: string, now: number): number[] {
  const times = (tries.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (times.length > 0) tries.set(key, times);
  else tries.delete(key);
  return times;
}

/** Whether any of `keys` (an email, an address) has used up its tries. */
export function tooManyTries(keys: string[], now = Date.now()): boolean {
  return keys.some((key) => recent(key, now).length >= MAX_TRIES);
}

/** Counts a try against each key. Call before checking the password, so guesses sent at once can't all get in ahead of the count. */
export function recordTry(keys: string[], now = Date.now()): void {
  // Bounded: someone cycling through made-up emails can't grow this without limit.
  if (tries.size > MAX_KEYS) tries.clear();
  for (const key of keys) tries.set(key, [...recent(key, now), now]);
}

/** Takes back each key's latest try, when the server failed rather than the password. */
export function forgiveTry(keys: string[]): void {
  for (const key of keys) tries.get(key)?.pop();
}

/** Forgets the keys' tries after a good sign-in. */
export function clearTries(keys: string[]): void {
  for (const key of keys) tries.delete(key);
}
