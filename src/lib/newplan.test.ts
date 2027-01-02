import { describe, expect, it } from "vitest";

import { buildPlan, type NewPlan } from "./newplan";
import { runOn } from "./plan";
import { cleanPlan } from "./planfile";

const TODAY = "2026-11-04"; // Wednesday
const RACE = { date: "2026-12-06", distance_m: 21097, goal_time_s: 6600 };
const MADE: NewPlan = { name: "Mine", race: RACE, week: [0, 8000, 0, 10000, 0, 16000, 0], cutbacks: true };
const built = (made: Partial<NewPlan> = {}) => {
  const result = buildPlan({ ...MADE, ...made }, {}, TODAY);
  if ("error" in result) throw new Error(result.error);
  return result.plan;
};

describe("buildPlan", () => {
  it("repeats the week from today to the race, with the longest run as the long run", () => {
    const plan = built();
    expect(plan.weeks).toHaveLength(5);
    expect(runOn(plan, "2026-11-03")).toBeUndefined();
    expect(runOn(plan, "2026-11-05")).toMatchObject({ type: "easy", distance_m: 10000 });
    expect(runOn(plan, "2026-11-14")).toMatchObject({ type: "long", distance_m: 16000 });
    expect(cleanPlan(plan)).toHaveProperty("plan");
  });

  it("makes every fourth week lighter when asked", () => {
    expect(built().weeks.map((w) => w.cutback)).toEqual([false, false, false, true, false]);
    expect(runOn(built(), "2026-11-28")).toMatchObject({ distance_m: 12000 });
    expect(runOn(built({ cutbacks: false }), "2026-11-28")).toMatchObject({ distance_m: 16000 });
  });

  it("keeps race week to easy runs and the race", () => {
    expect(built().weeks.at(-1)!.sessions).toMatchObject([
      { date: "2026-12-01", type: "easy" },
      { date: "2026-12-03", type: "easy" },
      { date: RACE.date, type: "race", distance_m: 21097 },
    ]);
  });

  it("has no long run in the week before a race early in the week", () => {
    const plan = built({ race: { ...RACE, date: "2026-12-07" } }); // Monday
    expect(runOn(plan, "2026-12-05")).toBeUndefined();
    expect(runOn(plan, "2026-12-03")).toMatchObject({ type: "easy" });
    expect(runOn(plan, "2026-11-28")).toMatchObject({ type: "long" });
  });

  it("refuses a past or distant race, an empty week and a run too long or short", () => {
    for (const made of [{ race: { ...RACE, date: TODAY } }, { race: { ...RACE, date: "2099-01-01" } }, { week: [0, 0, 0, 0, 0, 0, 0] }, { week: [1, 0, 0, 0, 0, 0, 0] }, { week: [NaN, 0, 0, 0, 0, 0, 0] }, { week: [60000, 0, 0, 0, 0, 0, 0] }]) {
      expect(buildPlan({ ...MADE, ...made }, {}, TODAY)).toHaveProperty("error");
    }
  });
});
