import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";

import { TABLES } from "./scope";
import { nightOn, readinessOn, trendOn, usualRange, wellnessBetween, type Wellness } from "./wellness";

function night(date: string, overrides: Partial<Wellness> = {}): Wellness {
  return { date, hrv_ms: 58, hrv_week_ms: 55, hrv_status: "BALANCED", sleep_s: 26400, rhr: 52, hrv_low_ms: null, hrv_high_ms: null, ...overrides };
}

describe("readinessOn", () => {
  it("compares last night with the 7 nights before", () => {
    const rows = [
      night("2026-10-21", { sleep_s: 1000, rhr: 90 }), // 8 nights back: left out
      night("2026-10-22", { sleep_s: 25200, rhr: 54 }),
      night("2026-10-27", { sleep_s: 25800, rhr: null }),
      night("2026-10-28", { sleep_s: null, rhr: 53 }),
      night("2026-10-29"),
    ];
    expect(readinessOn(rows, "2026-10-29")).toEqual({
      status: "BALANCED",
      hrv_ms: 58,
      hrv_week_ms: 55,
      sleep_s: 26400,
      usual_sleep_s: 25500,
      rhr: 52,
      usual_rhr: 54,
    });
  });

  it("is undefined without data for last night", () => {
    expect(readinessOn([night("2026-10-28")], "2026-10-29")).toBeUndefined();
    const empty = night("2026-10-29", { hrv_ms: null, hrv_status: null, sleep_s: null, rhr: null });
    expect(readinessOn([empty], "2026-10-29")).toBeUndefined();
  });

  it("has no status or usual values while Garmin builds a baseline", () => {
    const readiness = readinessOn([night("2026-10-29", { hrv_week_ms: null, hrv_status: "NONE" })], "2026-10-29");
    expect(readiness).toMatchObject({ status: null, hrv_week_ms: null, usual_sleep_s: null, usual_rhr: null });
  });
});

describe("usualRange", () => {
  it("is the mean plus or minus one standard deviation, skipping missing nights", () => {
    // Mean 90, sample SD 2.
    expect(usualRange([88, null, 90, 92])).toEqual({ lo: 88, hi: 92 });
  });

  it("says nothing from fewer than three nights", () => {
    expect(usualRange([80, null, 90])).toBeNull();
  });
});

describe("trendOn", () => {
  const rows = ["2026-10-25", "2026-10-26", "2026-10-27"].map((date, i) => night(date, { hrv_ms: 50 + i, rhr: 50 + 2 * i }));

  it("sets the nights against the week before last night, even when last night is missing", () => {
    const trend = trendOn(rows, "2026-10-28", 2);
    expect(trend.nights.map((n) => [n.date, n.rhr])).toEqual([
      ["2026-10-27", 54],
      ["2026-10-28", null],
    ]);
    expect(trend).toMatchObject({ balanced: false, hrv_range: { lo: 50, hi: 52 }, usual_rhr: 52, rhr_range: { lo: 50, hi: 54 }, usual_sleep_s: 26400 });
  });

  it("hands back plain objects, which SQLite's rows aren't, so the page can pass them to the charts", () => {
    const row = Object.assign(Object.create(null), night("2026-10-28"));
    expect(Object.getPrototypeOf(trendOn([row], "2026-10-28", 1).nights[0])).toBe(Object.prototype);
  });

  it("uses Garmin's latest balanced range once a night has one", () => {
    const trend = trendOn([...rows, night("2026-10-28", { hrv_low_ms: 48, hrv_high_ms: 63 }), night("2026-10-29")], "2026-10-29", 3);
    expect(trend).toMatchObject({ balanced: true, hrv_range: { lo: 48, hi: 63 } });
  });
});

describe("wellnessBetween", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cadent-"));
  afterAll(() => rmSync(dir, { recursive: true }));

  it("is empty when the database or table doesn't exist", () => {
    expect(wellnessBetween("user-a", "2026-10-22", "2026-10-29", path.join(dir, "missing.db"))).toEqual([]);
    const file = path.join(dir, "empty.db");
    new DatabaseSync(file).close();
    expect(wellnessBetween("user-a", "2026-10-22", "2026-10-29", file)).toEqual([]);
  });

  it("reads wellness in the date range", () => {
    const file = path.join(dir, "cadent.db");
    const db = new DatabaseSync(file);
    db.exec(TABLES.wellness);
    const insert = db.prepare("INSERT INTO wellness VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    insert.run("user-a", "2026-10-21", 50, 52, "BALANCED", 25000, 55, null, null);
    insert.run("user-a", "2026-10-29", 58, 55, "BALANCED", 26400, null, 50, 63);
    insert.run("user-b", "2026-10-29", 99, 99, "LOW", 100, 99, null, null);
    db.close();

    expect(wellnessBetween("user-a", "2026-10-22", "2026-10-29", file).map((w) => ({ ...w }))).toEqual([
      night("2026-10-29", { rhr: null, hrv_low_ms: 50, hrv_high_ms: 63 }),
    ]);
  });

  it("adds Garmin's baseline columns to a table from before them, read as null", () => {
    const file = path.join(dir, "older.db");
    const db = new DatabaseSync(file);
    db.exec(
      "CREATE TABLE wellness (user_id TEXT NOT NULL, date TEXT NOT NULL, hrv_ms INTEGER, hrv_week_ms INTEGER, " +
        "hrv_status TEXT, sleep_s INTEGER, rhr INTEGER, PRIMARY KEY (user_id, date))",
    );
    db.prepare("INSERT INTO wellness VALUES (?, ?, ?, ?, ?, ?, ?)").run("user-a", "2026-10-29", 58, 55, "BALANCED", 26400, 52);
    db.close();

    expect(wellnessBetween("user-a", "2026-10-29", "2026-10-29", file)).toEqual([night("2026-10-29")]);
  });
});

describe("nightOn", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cadent-"));
  afterAll(() => rmSync(dir, { recursive: true }));

  it("reads the user's own night, and is undefined without the table or the night", () => {
    const file = path.join(dir, "nights.db");
    const db = new DatabaseSync(file);
    expect(nightOn("user-a", "2026-10-29", file)).toBeUndefined();
    db.exec(TABLES.nights);
    const insert = db.prepare("INSERT INTO nights VALUES (?, ?, ?, ?, ?, ?, ?)");
    insert.run("user-a", "2026-10-29", 1000, 2000, '[[1000,2000,"deep"]]', "[[1000,50]]", "[]");
    insert.run("user-b", "2026-10-28", 1, 2, "[]", "[]", "[]");
    db.close();

    expect(nightOn("user-a", "2026-10-29", file)).toEqual({ start_s: 1000, end_s: 2000, stages: [[1000, 2000, "deep"]], hr: [[1000, 50]], hrv: [] });
    expect(nightOn("user-a", "2026-10-28", file)).toBeUndefined();
  });
});
