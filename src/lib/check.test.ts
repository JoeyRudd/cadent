import { describe, expect, it } from "vitest";

import type { Activity } from "./activities";
import { checkPlan, historyRange } from "./check";
import { shippedPlan as realPlan, type Plan } from "./plan";
import { LONG_RUN_SPIKE } from "./rules";

// One week whose only long run needs history to pass: 15 km against 8 km planned before it.
const plan: Plan = {
  name: "Test plan",
  race: { date: "2026-11-08", distance_m: 21097, goal_time_s: 6600 },
  zones: {},
  weeks: [
    {
      index: 1,
      start: "2026-10-19",
      cutback: false,
      sessions: [
        { date: "2026-10-20", kind: "run", type: "easy", distance_m: 7000 },
        { date: "2026-10-21", kind: "run", type: "tempo", distance_m: 8000 },
        { date: "2026-10-24", kind: "run", type: "long", distance_m: 15000 },
      ],
    },
  ],
};

function activity(date: string, km: number, type = "running"): Activity {
  return { id: date, date, type, distance_m: km * 1000, duration_s: km * 360, avg_hr: null };
}

// A day before any plan: the history is only the 30 days before the plan, and every planned run counts.
const BEFORE = "2000-01-01";

function spikes(p: Plan, activities: Activity[], today = BEFORE) {
  return checkPlan(p, activities, today).filter((f) => f.code === LONG_RUN_SPIKE);
}

describe("historyRange", () => {
  it("is the 30 days before the plan starts", () => {
    expect(historyRange(plan, BEFORE)).toEqual({ from: "2026-09-19", to: "2026-10-18" });
  });
});

describe("checkPlan", () => {
  it("compares the first long run with Garmin runs before the plan", () => {
    expect(spikes(plan, [activity("2026-10-17", 14)])).toEqual([]);
  });

  it("still catches a spike over the Garmin history", () => {
    const found = spikes(plan, [activity("2026-10-17", 12)]);
    expect(found.map((f) => [f.day, f.severity])).toEqual([["2026-10-24", "error"]]);
  });

  it("counts treadmill and trail runs, not other activities", () => {
    expect(spikes(plan, [activity("2026-10-17", 14, "treadmill_running")])).toEqual([]);
    expect(spikes(plan, [activity("2026-10-17", 14, "cycling")])).toHaveLength(1);
  });

  it("ignores activities outside the history range", () => {
    // Done inside the plan: the planned run on that day stands in for it.
    expect(spikes(plan, [activity("2026-10-19", 14)])).toHaveLength(1);
    // Older than the 30-day window.
    expect(spikes(plan, [activity("2026-09-18", 14)])).toHaveLength(1);
  });
});

// Two weeks: a 14 km long run planned in the first, then 15 km in the second. Before the plan, a 14 km run.
const twoWeeks: Plan = {
  ...plan,
  weeks: [
    {
      index: 1,
      start: "2026-10-19",
      cutback: false,
      sessions: [
        { date: "2026-10-20", kind: "run", type: "easy", distance_m: 7000 },
        { date: "2026-10-24", kind: "run", type: "long", distance_m: 14000 },
      ],
    },
    {
      index: 2,
      start: "2026-10-26",
      cutback: false,
      sessions: [
        { date: "2026-10-27", kind: "run", type: "easy", distance_m: 7000 },
        { date: "2026-10-31", kind: "run", type: "long", distance_m: 15000 },
      ],
    },
  ],
};

describe("checkPlan with today", () => {
  it("counts what was run, not what was planned, so a short week lowers the limit", () => {
    // The 14 km long run was cut to 8 km. Before the plan, nothing in the 30 days.
    const ran = [activity("2026-10-20", 7), activity("2026-10-24", 8)];
    const found = spikes(twoWeeks, ran, "2026-10-26");
    expect(found.map((f) => [f.day, f.severity])).toEqual([["2026-10-31", "error"]]);
    expect(found[0].message).toContain("8.8 km limit");
  });

  it("passes when the runs done keep the limit up", () => {
    const ran = [activity("2026-10-20", 7), activity("2026-10-24", 14)];
    expect(spikes(twoWeeks, ran, "2026-10-26")).toEqual([]);
  });

  it("doesn't check long runs already past", () => {
    // Without today, the first long run (14 km against nothing before the plan) would be flagged.
    expect(spikes(twoWeeks, []).map((f) => f.day)).toContain("2026-10-24");
    expect(spikes(twoWeeks, [activity("2026-10-24", 14)], "2026-10-26").map((f) => f.day)).not.toContain("2026-10-24");
  });

  it("counts runs still to come as planned", () => {
    // Today is the first long run's day: it hasn't synced yet, so its planned 14 km sets the second's limit.
    expect(spikes(twoWeeks, [activity("2026-10-17", 14)], "2026-10-24")).toEqual([]);
  });

  it("counts days Garmin hasn't synced as planned, not as zero", () => {
    // Last synced on the 22nd: the 14 km long run on the 24th was run but isn't in yet.
    const found = checkPlan(twoWeeks, [activity("2026-10-20", 7)], "2026-10-30", "2026-10-22");
    expect(found.filter((f) => f.code === LONG_RUN_SPIKE)).toEqual([]);
  });

  it("still skips long runs already past when Garmin hasn't synced them", () => {
    const found = checkPlan(twoWeeks, [], "2026-10-26", "");
    expect(found.filter((f) => f.code === LONG_RUN_SPIKE).map((f) => f.day)).not.toContain("2026-10-24");
  });

  it("takes in everything run since the plan started", () => {
    expect(historyRange(twoWeeks, "2026-10-26")).toEqual({ from: "2026-09-19", to: "2026-10-25" });
    expect(historyRange(twoWeeks, "2026-10-01")).toEqual({ from: "2026-09-19", to: "2026-10-18" });
  });
});

// data/plan.json with the two weeks Joey ran before it (Garmin, Oct 5-18). If a plan edit makes
// an error here, the plan needs changing, not this test.
describe("the real plan", () => {
  const before = [
    activity("2026-10-08", 5.2), activity("2026-10-10", 10),
    activity("2026-10-13", 7.1), activity("2026-10-14", 7), activity("2026-10-15", 6), activity("2026-10-17", 14),
  ];

  it("starts the day after this history", () => {
    expect(historyRange(realPlan, BEFORE).to).toBe("2026-10-18");
  });

  it("has no errors", () => {
    expect(checkPlan(realPlan, before, BEFORE).filter((f) => f.severity === "error")).toEqual([]);
  });
});
