import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { writeTable, type Activity } from "./activities";
import { changedPlan, checkChange, saveChange, savedChanges, tryChange, withChanges } from "./changes";
import { saveLiftDay } from "./lifts";
import { saveMove, withMoves } from "./moves";
import { sessionsOn, shippedPlan, type Plan } from "./plan";
import { savePlan } from "./plans";
import { TABLES } from "./scope";
import { addDays } from "./week";

const USER = "user-a";
const dir = mkdtempSync(path.join(tmpdir(), "cadent-changes-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const PLAN: Plan = {
  name: "Test",
  race: { date: "2027-05-02", distance_m: 21097, goal_time_s: 6600 },
  zones: {},
  weeks: [
    {
      index: 1,
      start: "2026-11-02",
      cutback: false,
      sessions: [
        { date: "2026-11-03", kind: "run", type: "easy", distance_m: 8000 },
        { date: "2026-11-07", kind: "run", type: "long", distance_m: 14000 },
      ],
    },
  ],
};

// Longest run in the 30 days before the plan: 14 km, so a long run may be up to 15.4 km.
const HISTORY: Activity[] = [{ id: "1", date: "2026-10-25", type: "running", distance_m: 14000, duration_s: 5000, avg_hr: null }];

const runOn = (plan: Plan, day: string) => sessionsOn(plan, day).find((s) => s.kind === "run");

describe("withChanges", () => {
  it("sets the distance by the plan's date, and a move still carries it", () => {
    const changed = withChanges(PLAN, { "2026-11-03": 6000 });
    expect(runOn(changed, "2026-11-03")).toMatchObject({ distance_m: 6000, planned_distance_m: 8000 });
    expect(runOn(changed, "2026-11-07")).not.toHaveProperty("planned_distance_m");
    const moved = withMoves(changed, { "2026-11-03": "2026-11-04" });
    expect(runOn(moved, "2026-11-04")).toMatchObject({ distance_m: 6000, planned_date: "2026-11-03" });
  });

  it("scales a run's time with its distance, so the pace stays", () => {
    const timed: Plan = structuredClone(PLAN);
    Object.assign(runOn(timed, "2026-11-03")!, { duration_s: 3000 });
    expect(runOn(withChanges(timed, { "2026-11-03": 6000 }), "2026-11-03")).toMatchObject({ distance_m: 6000, duration_s: 2250 });
  });
});

describe("checkChange", () => {
  it("allows a change within the rules", () => {
    expect(checkChange(PLAN, HISTORY, "2026-11-07", 15000, "2026-11-01")).toEqual({ warnings: [] });
  });

  it("refuses a long run over the 110% limit", () => {
    expect(checkChange(PLAN, HISTORY, "2026-11-07", 16000, "2026-11-01")).toHaveProperty("error");
  });

  it("allows a short run but says it's under the minimum", () => {
    const result = checkChange(PLAN, HISTORY, "2026-11-03", 4000, "2026-11-01");
    expect(result).toEqual({ warnings: [expect.stringContaining("under the 5 km minimum")] });
  });

  it("refuses lengthening a run that already breaks a rule, but allows shortening it", () => {
    const over = withChanges(PLAN, { "2026-11-07": 18000 });
    expect(checkChange(over, HISTORY, "2026-11-07", 30000, "2026-11-01")).toHaveProperty("error");
    expect(checkChange(over, HISTORY, "2026-11-07", 17000, "2026-11-01")).toHaveProperty("warnings");
  });

  it("judges the past by the day the run is on now", () => {
    expect(checkChange(PLAN, HISTORY, "2026-11-03", 6000, "2026-11-04", "2026-11-06")).toEqual({ warnings: [] });
    expect(checkChange(PLAN, HISTORY, "2026-11-07", 15000, "2026-11-05", "2026-11-04")).toHaveProperty("error");
  });

  it("refuses past runs, days with no run, and silly distances", () => {
    expect(checkChange(PLAN, HISTORY, "2026-11-03", 6000, "2026-11-04")).toHaveProperty("error");
    expect(checkChange(PLAN, HISTORY, "2026-11-04", 6000, "2026-11-01")).toHaveProperty("error");
    expect(checkChange(PLAN, HISTORY, "2026-11-03", 80000, "2026-11-01")).toHaveProperty("error");
    expect(checkChange(PLAN, HISTORY, "2026-11-03", 6000.5, "2026-11-01")).toHaveProperty("error");
  });
});

describe("saveChange", () => {
  it("saves, replaces and resets a change", () => {
    const file = path.join(dir, "cadent.db");
    expect(savedChanges(USER, file)).toEqual({});
    saveChange(USER, "2026-11-03", 6000, file);
    saveChange(USER, "2026-11-03", 7000, file);
    expect(savedChanges(USER, file)).toEqual({ "2026-11-03": 7000 });
    saveChange(USER, "2026-11-03", undefined, file);
    expect(savedChanges(USER, file)).toEqual({});
  });

  it("keeps each user's changes to themselves", () => {
    const file = path.join(dir, "shared.db");
    saveChange(USER, "2026-11-03", 6000, file);
    saveChange("user-b", "2026-11-03", 9000, file);
    expect(savedChanges(USER, file)).toEqual({ "2026-11-03": 6000 });
    expect(savedChanges("user-b", file)).toEqual({ "2026-11-03": 9000 });
    saveChange("user-b", "2026-11-03", undefined, file);
    expect(savedChanges(USER, file)).toEqual({ "2026-11-03": 6000 });
  });
});

// A day before any plan.
const BEFORE = "2000-01-01";

describe("tryChange", () => {
  // Against data/plan.json stored as the user's plan: its first run, checked from a day BEFORE it.
  const file = path.join(dir, "try.db");
  savePlan(USER, shippedPlan, file);
  const { plan } = changedPlan(USER, BEFORE, file)!;
  const first = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === "run")!;

  it("saves an allowed change, which changedPlan then applies, and resets it", () => {
    expect(tryChange(USER, first.date, 5500, BEFORE, first.date, file)).not.toHaveProperty("error");
    expect(savedChanges(USER, file)).toEqual({ [first.date]: 5500 });
    expect(runOn(changedPlan(USER, BEFORE, file)!.plan, first.date)).toMatchObject({ distance_m: 5500 });
    tryChange(USER, first.date, undefined, BEFORE, first.date, file);
    expect(savedChanges(USER, file)).toEqual({});
  });

  it("saves nothing when the change is refused", () => {
    expect(tryChange(USER, first.date, 500, BEFORE, first.date, file)).toHaveProperty("error");
    expect(savedChanges(USER, file)).toEqual({});
  });
});

describe("tryChange on a run already done", () => {
  const record = (file: string, date: string, distance_m: number, id = date) =>
    writeTable(
      TABLES.activities,
      (db) =>
        db
          .prepare("INSERT INTO activities (user_id, id, date, type, distance_m, duration_s) VALUES (?, ?, ?, ?, ?, ?)")
          .run(USER, id, date, "running", distance_m, 2000),
      file,
    );
  const setUp = (name: string) => {
    const file = path.join(dir, name);
    savePlan(USER, PLAN, file);
    return file;
  };

  it("changes a past run only once Garmin has recorded it", () => {
    const file = setUp("done.db");
    const change = (distance_m: number) => tryChange(USER, "2026-11-03", distance_m, "2026-11-04", "2026-11-03", file);
    expect(change(6000)).toHaveProperty("error");
    record(file, "2026-11-03", 6000);
    expect(change(80000)).toHaveProperty("error");
    expect(change(6000)).toEqual({ warnings: [] });
    expect(savedChanges(USER, file)).toEqual({ "2026-11-03": 6000 });
  });

  it("goes up to the longest single run that day, or back up to the plan's, and no further", () => {
    const file = setUp("limit.db");
    const change = (distance_m: number) => tryChange(USER, "2026-11-03", distance_m, "2026-11-03", "2026-11-03", file);
    record(file, "2026-11-03", 7960);
    expect(change(9000)).toHaveProperty("error");
    expect(change(6000)).toEqual({ warnings: [] });
    // Reads as 8.0 km, like the 7.96 km that was run.
    expect(change(8000)).toEqual({ warnings: [] });
    record(file, "2026-11-03", 10000, "second");
    expect(change(12000)).toHaveProperty("error");
    expect(change(10000)).toEqual({ warnings: [] });
    // 110% of the 10 km that was run.
    expect(tryChange(USER, "2026-11-07", 15000, "2026-11-03", "2026-11-07", file)).toHaveProperty("error");
    expect(tryChange(USER, "2026-11-07", 11000, "2026-11-03", "2026-11-07", file)).toEqual({ warnings: [] });
  });

  it("saves a shorter plan, but says when that puts a long run to come over the limit", () => {
    const file = setUp("shorter.db");
    expect(tryChange(USER, "2026-11-07", 8800, "2026-11-03", "2026-11-07", file)).toEqual({ warnings: [] });
    record(file, "2026-11-03", 6000);
    expect(tryChange(USER, "2026-11-03", 6000, "2026-11-03", "2026-11-03", file)).toEqual({
      warnings: [expect.stringContaining("over the 6.6 km limit")],
    });
    expect(savedChanges(USER, file)["2026-11-03"]).toBe(6000);
  });

  it("checks a long run only part run today against the rules when it's made longer", () => {
    const file = setUp("part.db");
    record(file, "2026-10-25", 14000);
    record(file, "2026-11-07", 2000);
    const change = (distance_m: number) => tryChange(USER, "2026-11-07", distance_m, "2026-11-07", "2026-11-07", file);
    expect(change(30000)).toEqual({ error: expect.stringContaining("over the 15.4 km limit") });
    expect(change(15000)).toEqual({ warnings: [] });
  });

  it("doesn't count what was run early on the later day it was planned", () => {
    const file = setUp("early.db");
    saveMove(USER, "2026-11-07", "2026-11-04", file);
    record(file, "2026-11-04", 18000);
    expect(tryChange(USER, "2026-11-07", 18000, "2026-11-05", "2026-11-04", file)).toHaveProperty("error");
  });

  it("leaves a run done on another day alone when its own day has an extra run", () => {
    const file = setUp("moved.db");
    saveMove(USER, "2026-11-03", "2026-11-05", file);
    saveMove(USER, "2026-11-07", "2026-11-04", file);
    for (const day of ["2026-11-03", "2026-11-04", "2026-11-05"]) record(file, day, 8000);
    expect(tryChange(USER, "2026-11-03", 6000, "2026-11-06", "2026-11-03", file)).toHaveProperty("error");
    expect(tryChange(USER, "2026-11-03", 6000, "2026-11-06", "2026-11-05", file)).toEqual({ warnings: [] });
  });
});

describe("changedPlan", () => {
  it("counts the lift days marked on the Week screen", () => {
    const file = path.join(dir, "lifts.db");
    savePlan(USER, shippedPlan, file);
    const day = changedPlan(USER, BEFORE, file)!.plan.weeks[0].start;
    saveLiftDay(USER, day, null, "Full body", file);
    saveLiftDay(USER, addDays(day, 4), "Upper body", null, file);
    const { plan } = changedPlan(USER, BEFORE, file)!;
    expect(sessionsOn(plan, day).filter((s) => s.kind === "lift")).toEqual([]);
    expect(sessionsOn(plan, addDays(day, 4))).toContainEqual({ date: addDays(day, 4), kind: "lift", name: "Upper body" });
  });
});

describe("changedPlan's from", () => {
  const file = path.join(dir, "synced.db");
  const sync = (at: string) =>
    writeTable(TABLES.syncs, (db) => db.prepare("INSERT OR REPLACE INTO syncs VALUES (?, ?)").run(USER, at), file);

  it("counts every day as planned before the first sync", () => {
    savePlan(USER, shippedPlan, file);
    expect(changedPlan(USER, "2026-10-30", file)!.from).toBe("");
  });

  it("counts days from the last sync on as planned, since later runs aren't in yet", () => {
    sync("2026-10-26T08:00:00+00:00");
    expect(changedPlan(USER, "2026-10-30", file)!.from).toBe("2026-10-26");
  });

  it("is today once synced today", () => {
    sync("2026-10-30T06:00:00+00:00");
    expect(changedPlan(USER, "2026-10-30", file)!.from).toBe("2026-10-30");
  });
});
