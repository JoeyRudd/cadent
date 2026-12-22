import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import type { Activity } from "./activities";
import { autoMoves, moveChoices, moveError, moveWarnings, saveMove, saveMoves, savedMoves, warningsIfMoved, withMoves } from "./moves";
import { sessionsOn, type Plan, type Session } from "./plan";
import { weekOf } from "./week";

const dir = mkdtempSync(path.join(tmpdir(), "cadent-moves-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Week 26's shape: lifts Mon/Wed/Sat, runs every day but Monday and Friday, Fri the rest day.
const SESSIONS: Session[] = [
  { date: "2026-10-26", kind: "lift", name: "Full-body A" },
  { date: "2026-10-27", kind: "run", type: "easy", distance_m: 8000 },
  { date: "2026-10-28", kind: "run", type: "tempo", distance_m: 8000 },
  { date: "2026-10-28", kind: "lift", name: "Full-body B", after_run: true },
  { date: "2026-10-29", kind: "run", type: "easy", distance_m: 7000 },
  { date: "2026-10-31", kind: "run", type: "long", distance_m: 15000 },
  { date: "2026-10-31", kind: "lift", name: "Upper", after_run: true },
  { date: "2026-11-01", kind: "run", type: "easy", distance_m: 5000 },
];
const PLAN: Plan = {
  name: "Test",
  race: { date: "2027-05-02", distance_m: 21097, goal_time_s: 6600 },
  zones: {},
  weeks: [{ index: 17, start: "2026-10-26", cutback: false, sessions: SESSIONS }],
};

// The same week, then a second with two runs and the race on its Sunday.
const TWO_WEEKS: Plan = {
  ...PLAN,
  race: { ...PLAN.race, date: "2026-11-08" },
  weeks: [
    ...PLAN.weeks,
    {
      index: 18,
      start: "2026-11-02",
      cutback: false,
      sessions: [
        { date: "2026-11-03", kind: "run", type: "easy", distance_m: 6000 },
        { date: "2026-11-08", kind: "run", type: "race", distance_m: 21097 },
      ],
    },
  ],
};

const runOn = (plan: Plan, day: string) => sessionsOn(plan, day).find((s) => s.kind === "run");

function activity(date: string, distance_m: number): Activity {
  return { id: date, date, type: "running", distance_m, duration_s: 3000, avg_hr: null };
}

describe("withMoves", () => {
  it("puts a moved run on its new day and leaves the lifts", () => {
    const moved = withMoves(PLAN, { "2026-10-27": "2026-10-30" });
    expect(runOn(moved, "2026-10-27")).toBeUndefined();
    expect(runOn(moved, "2026-10-30")).toMatchObject({ type: "easy", distance_m: 8000, planned_date: "2026-10-27" });
    expect(sessionsOn(moved, "2026-10-28").map((s) => s.kind)).toEqual(["run", "lift"]);
  });

  it("ignores a move outside the plan's weeks, left over from an older plan", () => {
    const moved = withMoves(PLAN, { "2026-10-27": "2026-11-03" });
    expect(runOn(moved, "2026-10-27")).not.toHaveProperty("planned_date");
  });

  it("ignores a leftover move onto a day that already has a run", () => {
    const moved = withMoves(PLAN, { "2026-10-27": "2026-10-29", "2026-10-28": "2026-10-30", "2026-10-31": "2026-10-30" });
    expect(sessionsOn(moved, "2026-10-29").filter((s) => s.kind === "run")).toHaveLength(1);
    expect(sessionsOn(moved, "2026-10-30").filter((s) => s.kind === "run")).toHaveLength(1);
    expect(runOn(moved, "2026-10-31")).toMatchObject({ type: "long" });
  });

  it("swaps two runs moved onto each other's days", () => {
    const moved = withMoves(PLAN, { "2026-10-27": "2026-10-28", "2026-10-28": "2026-10-27" });
    expect(runOn(moved, "2026-10-27")).toMatchObject({ type: "tempo", planned_date: "2026-10-28" });
    expect(runOn(moved, "2026-10-28")).toMatchObject({ type: "easy", planned_date: "2026-10-27" });
  });

  it("moves a run into another week of the plan", () => {
    const moved = withMoves(TWO_WEEKS, { "2026-10-31": "2026-11-04" });
    expect(moved.weeks[0].sessions.some((s) => s.kind === "run" && s.type === "long")).toBe(false);
    expect(moved.weeks[1].sessions).toContainEqual(expect.objectContaining({ date: "2026-11-04", type: "long" }));
    expect(weekOf(moved, [], "2026-11-04")?.planned_m).toBe(6000 + 15000 + 21097);
  });
});

describe("a moved week against Garmin", () => {
  it("counts the run on its new day, and still shows a run on the day it left", () => {
    const moved = withMoves(PLAN, { "2026-10-27": "2026-10-26" });
    const ran = [activity("2026-10-26", 8200), activity("2026-10-27", 5000)];
    const week = weekOf(moved, ran, "2026-10-29");
    expect(week?.days[0]).toMatchObject({ planned_m: 8000, actual_m: 8200, status: "done" });
    expect(week?.days[1]).toMatchObject({ planned_m: 0, actual_m: 5000, status: "extra" });
    expect(week?.actual_m).toBe(13200);
  });
});

describe("moveError", () => {
  it("allows any other day of the plan, a day with a run included", () => {
    expect(moveError(PLAN, "2026-10-27", "2026-10-30")).toBeUndefined();
    expect(moveError(PLAN, "2026-10-27", "2026-10-29")).toBeUndefined();
    expect(moveError(TWO_WEEKS, "2026-10-27", "2026-11-05")).toBeUndefined();
  });

  it("refuses the same day, a day outside the plan, or a day with nothing to move", () => {
    expect(moveError(PLAN, "2026-10-27", "2026-10-27")).toMatch(/another day/);
    expect(moveError(PLAN, "2026-10-27", "2026-11-02")).toMatch(/another day/);
    expect(moveError(PLAN, "2026-10-27", "not-a-day")).toMatch(/another day/);
    expect(moveError(PLAN, "2026-10-30", "2026-10-26")).toMatch(/no run/);
  });

  it("keeps the race on race day, and a recorded run where it was run", () => {
    expect(moveError(TWO_WEEKS, "2026-11-08", "2026-11-07")).toMatch(/race day/);
    expect(moveError(TWO_WEEKS, "2026-11-03", "2026-11-08")).toMatch(/race day/);
    expect(moveError(PLAN, "2026-10-27", "2026-10-29", new Set(["2026-10-29"]))).toMatch(/can't swap/);
    expect(moveError(PLAN, "2026-10-27", "2026-10-30", new Set(["2026-10-27"]))).toMatch(/stays where you ran/);
  });
});

describe("moveChoices", () => {
  it("is the run's week and the one after, each day with its run and why it's blocked", () => {
    const weeks = moveChoices(TWO_WEEKS, "2026-10-27", new Set(["2026-10-29"]));
    expect(weeks.map((w) => w.start)).toEqual(["2026-10-26", "2026-11-02"]);
    expect(weeks[0].days[1]).toEqual({ date: "2026-10-27" });
    expect(weeks[0].days[2]).toEqual({ date: "2026-10-28", run: "Tempo" });
    expect(weeks[0].days[3]).toMatchObject({ run: "Easy run", blocked: expect.stringMatching(/done/) });
    expect(weeks[1].days[6]).toMatchObject({ run: "Race", blocked: expect.stringMatching(/race day/) });
  });

  it("is empty outside the plan", () => {
    expect(moveChoices(PLAN, "2026-11-10", new Set())).toEqual([]);
  });
});

describe("moveWarnings", () => {
  it("is quiet for the plan as written", () => {
    expect(moveWarnings(PLAN, "2026-10-27")).toEqual([]);
  });

  it("flags a week with no rest day", () => {
    // Tuesday's run on Friday leaves Tuesday free; Wednesday's keeps its lift there.
    expect(moveWarnings(withMoves(PLAN, { "2026-10-27": "2026-10-30" }), "2026-10-30")).toEqual([]);
    expect(moveWarnings(withMoves(PLAN, { "2026-10-28": "2026-10-30" }), "2026-10-30")[0]).toMatch(/rest day/);
  });

  it("flags a long run the day after a full-body lift", () => {
    const moved = withMoves(PLAN, { "2026-10-29": "2026-10-30", "2026-10-31": "2026-10-29" });
    expect(moveWarnings(moved, "2026-10-29")).toContainEqual(expect.stringMatching(/full-body/));
  });
});

describe("warningsIfMoved", () => {
  it("says before a move what moveWarnings says after it", () => {
    for (const day of ["2026-10-26", "2026-10-28", "2026-10-30", "2026-11-01"]) {
      const swap = runOn(PLAN, day) ? { [day]: "2026-10-31" } : {};
      expect(warningsIfMoved(PLAN, "2026-10-31", day)).toEqual(moveWarnings(withMoves(PLAN, { "2026-10-31": day, ...swap }), day));
    }
  });

  it("warns about filling the rest day", () => {
    expect(warningsIfMoved(PLAN, "2026-10-28", "2026-10-30")[0]).toMatch(/rest day/);
  });
});

describe("saveMove", () => {
  it("saves, replaces and deletes a move", () => {
    const file = path.join(dir, "cadent.db");
    expect(savedMoves("user-a", file)).toEqual({});
    saveMove("user-a", "2026-10-27", "2026-10-30", file);
    saveMove("user-a", "2026-10-27", "2026-10-26", file);
    expect(savedMoves("user-a", file)).toEqual({ "2026-10-27": "2026-10-26" });
    expect(savedMoves("user-b", file)).toEqual({});
    saveMove("user-a", "2026-10-27", "2026-10-27", file);
    expect(savedMoves("user-a", file)).toEqual({});
  });

  it("saves a swap's two moves together", () => {
    const file = path.join(dir, "swap.db");
    saveMoves("user-a", [["2026-10-27", "2026-10-28"], ["2026-10-28", "2026-10-27"]], file);
    expect(savedMoves("user-a", file)).toEqual({ "2026-10-27": "2026-10-28", "2026-10-28": "2026-10-27" });
  });
});

describe("autoMoves", () => {
  const ran = (...days: string[]) => days.map((d) => activity(d, 8000));

  it("leaves a week run on schedule alone", () => {
    expect(autoMoves(PLAN, ran("2026-10-27", "2026-10-28"), "2026-10-28")).toEqual({});
  });

  it("gives a run on an unplanned day the earliest run not yet done", () => {
    // Monday instead of Tuesday: that's Run 1.
    expect(autoMoves(PLAN, ran("2026-10-26"), "2026-10-27")).toEqual({ "2026-10-27": "2026-10-26" });
    // Thursday skipped, run on Friday instead.
    expect(autoMoves(PLAN, ran("2026-10-27", "2026-10-28", "2026-10-30"), "2026-10-31")).toEqual({ "2026-10-29": "2026-10-30" });
  });

  it("rolls a run not done forward, in order, to the next free day from today", () => {
    // Today is Friday: Wednesday's tempo goes to today; Thursday's easy has nowhere left before the long run.
    expect(autoMoves(PLAN, ran("2026-10-27"), "2026-10-30")).toEqual({ "2026-10-28": "2026-10-30" });
  });

  it("counts a run beyond the plan's as a bonus, and leaves past weeks and weeks to come as they are", () => {
    const all = ran("2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-31", "2026-11-01");
    expect(autoMoves(PLAN, all, "2026-11-01")).toEqual({});
    expect(autoMoves(PLAN, [], "2026-11-05")).toEqual({});
    expect(autoMoves(PLAN, [], "2026-10-20")).toEqual({});
  });

  it("keeps the plan's own day as planned_date when it lines up a run that was already moved", () => {
    const moved = withMoves(PLAN, { "2026-10-27": "2026-10-30" });
    const lined = withMoves(moved, { "2026-10-30": "2026-10-26" }, true);
    expect(runOn(lined, "2026-10-26")).toMatchObject({ planned_date: "2026-10-27", lined_up: true });
    // A move the runner made isn't marked: it can still be moved by hand.
    expect(runOn(moved, "2026-10-30")?.lined_up).toBeUndefined();
  });
});
