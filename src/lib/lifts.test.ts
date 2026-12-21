import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import type { Activity } from "./activities";
import { autoLifts, saveLiftDay, savedLiftDays, withLifts } from "./lifts";
import { moveWarnings, tryMove } from "./moves";
import { sessionsOn, type Plan, type Run } from "./plan";
import { savePlan } from "./plans";
import { addDays } from "./week";

const USER = "user-a";

const dir = mkdtempSync(path.join(tmpdir(), "cadent-lifts-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// One week: a full-body lift Monday, runs Tuesday and the long run Saturday, the rest of the days free.
const PLAN: Plan = {
  name: "Test",
  race: { date: "2027-05-02", distance_m: 21097, goal_time_s: 6600 },
  zones: {},
  weeks: [
    {
      index: 17,
      start: "2026-10-26",
      cutback: false,
      sessions: [
        { date: "2026-10-26", kind: "lift", name: "Full-body A" },
        { date: "2026-10-27", kind: "run", type: "easy", distance_m: 8000 },
        { date: "2026-10-31", kind: "run", type: "long", distance_m: 15000 },
      ],
    },
  ],
};

const liftOn = (plan: Plan, day: string) => sessionsOn(plan, day).find((s) => s.kind === "lift");

describe("autoLifts", () => {
  const lifted = (...days: string[]): Activity[] =>
    days.map((date) => ({ id: date, date, type: "strength_training", distance_m: 0, duration_s: 2700, avg_hr: null }));

  it("leaves a lift done on its own day alone", () => {
    expect(autoLifts(PLAN, lifted("2026-10-26"), "2026-10-28")).toEqual({});
  });

  it("moves the week's lift not yet done to a rest day with a strength session", () => {
    const days = autoLifts(PLAN, lifted("2026-10-28"), "2026-10-28");
    expect(days).toEqual({ "2026-10-26": null, "2026-10-28": "Full-body A" });
    const lined = withLifts(PLAN, days);
    expect(liftOn(lined, "2026-10-26")).toBeUndefined();
    expect(liftOn(lined, "2026-10-28")).toMatchObject({ name: "Full-body A" });
  });

  it("counts a lift beyond the plan's as a bonus, ignores runs, and leaves weeks to come as planned", () => {
    expect(autoLifts(PLAN, lifted("2026-10-26", "2026-10-29"), "2026-10-29")).toEqual({});
    const run: Activity = { id: "r", date: "2026-10-29", type: "running", distance_m: 8000, duration_s: 2700, avg_hr: null };
    expect(autoLifts(PLAN, [run], "2026-10-29")).toEqual({});
    expect(autoLifts(PLAN, [], "2026-10-20")).toEqual({});
  });
});

describe("withLifts", () => {
  it("adds a lift, takes a plan lift off, and leaves runs and unmarked days alone", () => {
    const lifted = withLifts(PLAN, { "2026-10-26": null, "2026-10-29": "Upper body" });
    expect(liftOn(lifted, "2026-10-26")).toBeUndefined();
    expect(liftOn(lifted, "2026-10-29")).toEqual({ date: "2026-10-29", kind: "lift", name: "Upper body" });
    expect(sessionsOn(lifted, "2026-10-27")).toEqual(sessionsOn(PLAN, "2026-10-27"));
    expect(lifted.weeks[0].sessions.map((s) => s.date)).toEqual(["2026-10-27", "2026-10-29", "2026-10-31"]);
  });

  it("replaces a plan lift rather than adding a second one", () => {
    const lifted = withLifts(PLAN, { "2026-10-26": "Lower body" });
    expect(sessionsOn(lifted, "2026-10-26")).toEqual([{ date: "2026-10-26", kind: "lift", name: "Lower body" }]);
  });

  it("ignores a day outside the plan", () => {
    expect(withLifts(PLAN, { "2027-06-01": "Full-body" })).toEqual(PLAN);
  });

  it("counts an added full-body lift for the rest-day rules, by either spelling", () => {
    expect(moveWarnings(PLAN, "2026-10-30")).toEqual([]);
    for (const name of ["Full-body", "Full body"]) {
      expect(moveWarnings(withLifts(PLAN, { "2026-10-30": name }), "2026-10-30")).toContain(
        "The long run is the day after a full-body lift. The plan keeps those apart.",
      );
    }
  });
});

describe("saveLiftDay", () => {
  it("is empty before anything is marked", () => {
    expect(savedLiftDays(USER, path.join(dir, "missing.db"))).toEqual({});
  });

  it("saves, replaces, and deletes the row once a day is back to the plan's lift", () => {
    const file = path.join(dir, "cadent.db");
    saveLiftDay(USER, "2026-10-29", "Upper body", undefined, file);
    saveLiftDay(USER, "2026-10-26", null, "Full-body A", file);
    expect(savedLiftDays(USER, file)).toEqual({ "2026-10-29": "Upper body", "2026-10-26": null });
    // Another user's days are their own.
    expect(savedLiftDays("user-b", file)).toEqual({});

    saveLiftDay(USER, "2026-10-29", "Lower body", undefined, file);
    saveLiftDay(USER, "2026-10-26", "Full-body A", "Full-body A", file);
    saveLiftDay(USER, "2026-10-29", null, undefined, file);
    expect(savedLiftDays(USER, file)).toEqual({});
  });
});

describe("tryMove", () => {
  it("warns about a marked full-body lift the day before the long run's new day", () => {
    // The test plan's long run, a day earlier, with a full-body lift marked the day before that.
    const file = path.join(dir, "move.db");
    savePlan(USER, PLAN, file);
    const long = PLAN.weeks[0].sessions.find((s): s is Run => s.kind === "run" && s.type === "long")!;
    const to = addDays(long.date, -1);
    saveLiftDay(USER, addDays(to, -1), "Full body", null, file);
    expect(tryMove(USER, long.date, to, file)).toEqual({
      warnings: expect.arrayContaining(["The long run is the day after a full-body lift. The plan keeps those apart."]),
    });
  });
});
