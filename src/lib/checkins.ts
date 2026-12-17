// How each run felt, saved from the run detail screen: the app's only write to the database.
// Server-only. One check-in per day; saving again replaces it.

import { dbPath, readTable, writeTable } from "./activities";
import { isDay } from "./plan";
import { TABLES } from "./scope";


export type CheckIn = {
  date: string; // local "YYYY-MM-DD"
  effort: number; // 1–10
  pain: boolean;
};

/** What the check-in form last saved, or why saving failed. */
export type CheckInState = { saved?: CheckIn; error?: string };

/** The check-in form's fields as a check-in, or undefined if anything is missing or out of range. */
export function parseCheckIn(date: string, form: FormData): CheckIn | undefined {
  const effort = Number(form.get("effort"));
  const pain = form.get("pain");
  if (!isDay(date) || !Number.isInteger(effort) || effort < 1 || effort > 10) return undefined;
  if (pain !== "0" && pain !== "1") return undefined;
  return { date, effort, pain: pain === "1" };
}

/** The user's check-in saved for `date`, if any. */
export function checkInOn(userId: string, date: string, file = dbPath()): CheckIn | undefined {
  return readTable(
    "checkins",
    undefined,
    (db) => {
      const row = db.prepare("SELECT effort, pain FROM checkins WHERE user_id = ? AND date = ?").get(userId, date) as
        | { effort: number; pain: number }
        | undefined;
      return row && { date, effort: row.effort, pain: row.pain === 1 };
    },
    file,
  );
}

/** Saves the day's check-in, replacing any earlier one. Creates the file and table on first use. */
export function saveCheckIn(userId: string, { date, effort, pain }: CheckIn, file = dbPath()): void {
  writeTable(
    TABLES.checkins,
    (db) =>
      db
        .prepare(
          `INSERT INTO checkins (user_id, date, effort, pain, saved_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id, date) DO UPDATE SET effort = excluded.effort, pain = excluded.pain, saved_at = excluded.saved_at`,
        )
        .run(userId, date, effort, pain ? 1 : 0, new Date().toISOString()),
    file,
  );
}
