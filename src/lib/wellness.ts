// Overnight wellness Garmin recorded (HRV, sleep, resting HR), read from the SQLite file the
// Python sync script writes. A missing file or table means nothing has synced yet.

import { dbPath, readTable } from "./activities";
import type { Night } from "./night";
import { addDays } from "./week";

const STATUSES = ["BALANCED", "UNBALANCED", "LOW", "POOR"] as const;

/** Garmin's HRV status. Missing while Garmin is still building a baseline. */
export type HrvStatus = (typeof STATUSES)[number];

function isHrvStatus(status: string | null): status is HrvStatus {
  return STATUSES.includes(status as HrvStatus);
}

export type Wellness = {
  date: string; // local "YYYY-MM-DD", the morning after the night
  hrv_ms: number | null;
  hrv_week_ms: number | null;
  hrv_status: string | null;
  sleep_s: number | null;
  rhr: number | null;
  // Garmin's balanced range for hrv_week_ms. Null before Garmin has a baseline or the sync stored one.
  hrv_low_ms: number | null;
  hrv_high_ms: number | null;
};

export type Readiness = {
  status: HrvStatus | null;
  hrv_ms: number | null;
  hrv_week_ms: number | null;
  sleep_s: number | null;
  usual_sleep_s: number | null;
  rhr: number | null;
  usual_rhr: number | null;
};

/** The user's wellness dated `from` to `to`, inclusive. */
export function wellnessBetween(userId: string, from: string, to: string, file = dbPath()): Wellness[] {
  return readTable(
    "wellness",
    [],
    (db) =>
      db
        .prepare(
          "SELECT date, hrv_ms, hrv_week_ms, hrv_status, sleep_s, rhr, hrv_low_ms, hrv_high_ms FROM wellness " +
            "WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date",
        )
        .all(userId, from, to) as Wellness[],
    file,
  );
}

/** The night that ended on the morning of `date`, or undefined when the sync has no detail for it. */
export function nightOn(userId: string, date: string, file = dbPath()): Night | undefined {
  return readTable(
    "nights",
    undefined,
    (db) => {
      const row = db.prepare("SELECT start_s, end_s, stages, hr, hrv FROM nights WHERE user_id = ? AND date = ?").get(userId, date) as
        | { start_s: number; end_s: number; stages: string; hr: string; hrv: string }
        | undefined;
      return row && { ...row, stages: JSON.parse(row.stages), hr: JSON.parse(row.hr), hrv: JSON.parse(row.hrv) };
    },
    file,
  );
}

/** Rounded mean of the numbers present, or null if there are none. */
export function usual(values: (number | null)[]): number | null {
  const present = values.filter((v): v is number => v !== null);
  return present.length ? Math.round(present.reduce((sum, v) => sum + v, 0) / present.length) : null;
}

/**
 * The usual range: the mean of the nights given, plus or minus one standard deviation. HRV (and sleep and
 * resting HR alike) is judged against your own normal spread, not against zero. Null with fewer than three
 * nights, too few to say what's usual.
 */
export function usualRange(values: (number | null)[]): { lo: number; hi: number } | null {
  const present = values.filter((v): v is number => v !== null);
  if (present.length < 3) return null;
  const mean = present.reduce((sum, v) => sum + v, 0) / present.length;
  const sd = Math.sqrt(present.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (present.length - 1));
  return { lo: Math.round(mean - sd), hi: Math.round(mean + sd) };
}

/**
 * Last night against the 7 nights before it. Undefined when Garmin has nothing for last night.
 * HRV's average is Garmin's own; sleep and resting HR are averaged here.
 */
export function readinessOn(rows: Wellness[], today: string): Readiness | undefined {
  const night = rows.find((r) => r.date === today);
  if (!night || (night.hrv_ms === null && night.sleep_s === null && night.rhr === null)) return undefined;

  const before = rows.filter((r) => addDays(today, -7) <= r.date && r.date < today);
  return {
    status: isHrvStatus(night.hrv_status) ? night.hrv_status : null,
    hrv_ms: night.hrv_ms,
    hrv_week_ms: night.hrv_week_ms,
    sleep_s: night.sleep_s,
    usual_sleep_s: usual(before.map((r) => r.sleep_s)),
    rhr: night.rhr,
    usual_rhr: usual(before.map((r) => r.rhr)),
  };
}

export type Range = { lo: number; hi: number };

/** The nights up to last night and what's usual for each measure, one steady reference for all of them. */
export type Trend = {
  /** Oldest first, all null for a night Garmin has nothing for. */
  nights: Wellness[];
  /** Garmin's balanced range where it has one (`balanced`), which its verdict is based on; else the usual. */
  hrv_range: Range | null;
  balanced: boolean;
  usual_sleep_s: number | null;
  usual_rhr: number | null;
  rhr_range: Range | null;
};

/** The `count` nights up to `today`, against the 7 nights before it (the same window as `readinessOn`). */
export function trendOn(rows: Wellness[], today: string, count: number): Trend {
  const nights = Array.from({ length: count }, (_, i) => {
    const date = addDays(today, i - count + 1);
    // Copied: SQLite's rows have no prototype, and only plain objects can be passed to a client component.
    return {
      ...(rows.find((r) => r.date === date) ?? { date, hrv_ms: null, hrv_week_ms: null, hrv_status: null, sleep_s: null, rhr: null, hrv_low_ms: null, hrv_high_ms: null }),
    };
  });
  const before = rows.filter((r) => addDays(today, -7) <= r.date && r.date < today);
  const garmin = nights.findLast((n) => n.hrv_low_ms !== null && n.hrv_high_ms !== null);
  return {
    nights,
    hrv_range: garmin ? { lo: garmin.hrv_low_ms!, hi: garmin.hrv_high_ms! } : usualRange(before.map((r) => r.hrv_ms)),
    balanced: garmin !== undefined,
    usual_sleep_s: usual(before.map((r) => r.sleep_s)),
    usual_rhr: usual(before.map((r) => r.rhr)),
    rhr_range: usualRange(before.map((r) => r.rhr)),
  };
}
