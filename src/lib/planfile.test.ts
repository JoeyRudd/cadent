import { describe, expect, it } from "vitest";

import planJson from "../../data/plan.json";
import { checkPlan } from "./check";
import { cleanPlan, MAX_PLAN_CHARS, parsePlan, parseWorkout, planFile } from "./planfile";
import type { Plan } from "./plan";

/** The smallest plan the format allows: one Monday week, one run and one lift. */
function minimal(): Record<string, unknown> {
  return {
    schema: "cadent.plan/v1",
    name: "Test plan",
    race: { date: "2027-05-02", distance_m: 21097, goal_time_s: 6600 },
    zones: { z2: [142, 158] },
    weeks: [
      {
        index: 1,
        start: "2026-11-02",
        cutback: false,
        sessions: [
          { date: "2026-11-03", kind: "run", type: "easy", distance_m: 8000, zone: "z2" },
          { date: "2026-11-04", kind: "lift", name: "Full-body A" },
        ],
      },
    ],
  };
}

const parse = (plan: unknown) => parsePlan(JSON.stringify(plan));
const error = (plan: unknown) => {
  const result = parse(plan);
  if (!("error" in result)) throw new Error("Expected the plan to be refused.");
  return result.error;
};

describe("parsePlan", () => {
  it("accepts the plan the app ships with, keeping every session as written", () => {
    const result = parse(planJson);
    if ("error" in result) throw new Error(result.error);
    const shipped = planJson as unknown as Plan;
    expect(result.plan.name).toBe(shipped.name);
    expect(result.plan.race).toEqual(shipped.race);
    expect(result.plan.zones).toEqual(shipped.zones);
    expect(result.plan.weeks.map((w) => w.sessions)).toEqual(shipped.weeks.map((w) => w.sessions));
    // What the safety rules say about it is the same as for the file as shipped.
    expect(checkPlan(result.plan, [], "2000-01-01")).toEqual(checkPlan(shipped, [], "2000-01-01"));
  });

  it("drops fields the app doesn't use", () => {
    const plan = minimal();
    (plan as { settings?: unknown }).settings = { min_run_m: 5000 };
    (plan.weeks as { phase?: string }[])[0].phase = "base";
    const result = parse(plan);
    expect(result).not.toHaveProperty("error");
    expect(JSON.stringify(result)).not.toMatch(/settings|phase|min_run_m/);
  });

  it("puts a week's sessions in date order and treats a missing cutback as false", () => {
    const plan = minimal();
    const week = (plan.weeks as Record<string, unknown>[])[0];
    delete week.cutback;
    week.sessions = [...(week.sessions as unknown[])].reverse();
    const result = parse(plan) as { plan: Plan };
    expect(result.plan.weeks[0].cutback).toBe(false);
    expect(result.plan.weeks[0].sessions.map((s) => s.date)).toEqual(["2026-11-03", "2026-11-04"]);
  });

  it("keeps a run's optional detail: target time, pace, extras and workout blocks", () => {
    const plan = minimal();
    const run = (plan.weeks as { sessions: Record<string, unknown>[] }[])[0].sessions[0];
    run.duration_s = 3900;
    run.pace_s_per_km = [400, 420];
    run.extras = [{ type: "strides", reps: 4, duration_s: 20 }];
    run.blocks = [{ label: "reps", reps: 5, distance_m: 1000, pace_s_per_km: [300, 310], recovery_s: 90, zone: "z4" }];
    const result = parse(plan) as { plan: Plan };
    expect(result.plan.weeks[0].sessions[0]).toMatchObject({ duration_s: 3900, pace_s_per_km: [400, 420], extras: [{ reps: 4 }], blocks: [{ reps: 5 }] });
  });

  it("says what's wrong, in words, for each way a plan can be malformed", () => {
    const cases: [string, (plan: Record<string, unknown>) => void, RegExp][] = [
      ["the wrong schema", (p) => (p.schema = "other/v2"), /cadent\.plan\/v1/],
      ["no name", (p) => delete p.name, /name/],
      ["a race date that isn't a day", (p) => ((p.race as Record<string, unknown>).date = "2027-02-30"), /race date.*YYYY-MM-DD/i],
      ["a zone with low above high", (p) => (p.zones = { z2: [158, 142] }), /low to high/],
      ["no weeks", (p) => (p.weeks = []), /no weeks/],
      ["weeks that aren't a list", (p) => (p.weeks = "soon"), /weeks should be a list/],
      ["a week not starting on a Monday", (p) => ((p.weeks as { start: string }[])[0].start = "2026-11-03"), /Monday/],
      ["a session outside its week", (p) => ((p.weeks as { sessions: { date: string }[] }[])[0].sessions[0].date = "2026-11-09"), /outside week 1/],
      ["an unknown run type", (p) => ((p.weeks as { sessions: { type: string }[] }[])[0].sessions[0].type = "jog"), /type/],
      ["a negative distance", (p) => ((p.weeks as { sessions: { distance_m: number }[] }[])[0].sessions[0].distance_m = -5), /distance_m.*positive/],
      ["a distance that isn't a number", (p) => ((p.weeks as { sessions: { distance_m: unknown }[] }[])[0].sessions[0].distance_m = "8 km"), /distance_m/],
      ["a target time that isn't a number", (p) => ((p.weeks as { sessions: { duration_s: unknown }[] }[])[0].sessions[0].duration_s = "65 min"), /duration_s/],
      ["an absurd distance", (p) => ((p.weeks as { sessions: { distance_m: number }[] }[])[0].sessions[0].distance_m = 1e9), /distance_m/],
      ["a lift with no name", (p) => delete (p.weeks as { sessions: Record<string, unknown>[] }[])[0].sessions[1].name, /name/],
      ["a session that is neither run nor lift", (p) => ((p.weeks as { sessions: { kind: string }[] }[])[0].sessions[1].kind = "swim"), /"run" or "lift"/],
    ];
    for (const [what, mutate, message] of cases) {
      const plan = minimal();
      mutate(plan);
      expect(error(plan), what).toMatch(message);
    }
  });

  it("refuses weeks out of order or repeated", () => {
    const plan = minimal();
    const weeks = plan.weeks as Record<string, unknown>[];
    weeks.push({ ...weeks[0], index: 2, sessions: [] });
    expect(error(plan)).toMatch(/after the week before/);
  });

  it("refuses text that isn't JSON, isn't an object, or is too big, without throwing", () => {
    expect(parsePlan("not json")).toEqual({ error: "That isn't valid JSON." });
    for (const junk of ["null", "5", '"x"', "[]", "true"]) expect(parsePlan(junk)).toHaveProperty("error");
    expect(parsePlan(" ".repeat(MAX_PLAN_CHARS + 1))).toEqual({ error: "That plan is too big." });
  });

  it("refuses a plan with far too many weeks or sessions", () => {
    const manyWeeks = minimal();
    const first = (manyWeeks.weeks as { start: string }[])[0];
    manyWeeks.weeks = Array.from({ length: 201 }, (_, i) => ({
      ...first,
      index: i + 1,
      start: new Date(Date.UTC(2026, 10, 2) + i * 7 * 86_400_000).toISOString().slice(0, 10),
      sessions: [],
    }));
    expect(error(manyWeeks)).toMatch(/more than 200/);

    const manySessions = minimal();
    (manySessions.weeks as { sessions: unknown[] }[])[0].sessions = Array.from({ length: 51 }, () => ({
      date: "2026-11-03",
      kind: "lift",
      name: "x",
    }));
    expect(error(manySessions)).toMatch(/more than 50/);
  });
});

describe("the format's repeats, distance recoveries and lap-button steps", () => {
  /** The plan with `blocks` on its run. */
  const withBlocks = (blocks: unknown) => {
    const plan = minimal();
    (plan.weeks as { sessions: Record<string, unknown>[] }[])[0].sessions[0].blocks = blocks;
    return plan;
  };
  const blocks = [
    { label: "warm-up", duration_s: 900, zone: "z2", lap_button: true },
    { label: "hills", reps: 3, recovery_s: 120, steps: [{ label: "up", duration_s: 60, hr_ceiling: 180 }, { label: "jog", distance_m: 200 }] },
    { label: "reps", reps: 4, distance_m: 400, recovery_m: 200 },
  ];

  it("keeps them", () => {
    const result = parse(withBlocks(blocks)) as { plan: Plan };
    expect(result.plan.weeks[0].sessions[0]).toMatchObject({ blocks });
  });

  it("calls a repeat with no label one, and drops lap_button: false", () => {
    const result = parse(withBlocks([{ reps: 2, steps: [{ label: "run", duration_s: 60, lap_button: false }] }])) as { plan: Plan };
    expect(result.plan.weeks[0].sessions[0]).toMatchObject({ blocks: [{ label: "repeat", reps: 2, steps: [{ label: "run", duration_s: 60 }] }] });
    expect(JSON.stringify(result)).not.toContain("lap_button");
  });

  it("refuses the rest, naming the week and the day", () => {
    const step = { label: "run", duration_s: 60 };
    const cases: [unknown, RegExp][] = [
      [[{ label: "x", reps: 2, steps: [{ ...step, reps: 2 }] }], /can't have reps/],
      [[{ label: "x", reps: 2, steps: [{ label: "y", reps: 2, steps: [step] }] }], /can't be nested|can't have reps/],
      [[{ label: "x", reps: 2, steps: [{ label: "y", steps: [step] }] }], /can't have steps/],
      [[{ label: "x", reps: 2, steps: [] }], /at least one step/],
      [[{ label: "x", reps: 2, steps: Array(21).fill(step) }], /more than 20/],
      [[{ label: "x", reps: 1.5, steps: [step] }], /whole number/],
      [[{ label: "x", reps: 101, steps: [step] }], /up to 100/],
      [[{ label: "x", steps: [step] }], /reps should be/],
      [[{ label: "x", reps: 2, steps: [step], distance_m: 5000 }], /distance_m belongs on one of them/],
      [[{ label: "x", reps: 2, recovery_s: 60, recovery_m: 200 }], /not both/],
      [[{ label: "x", lap_button: true }], /estimate/],
      [[{ ...step, lap_button: "yes" }], /true or false/],
      [[null], /should be an object/],
    ];
    for (const [bad, message] of cases) {
      expect(error(withBlocks(bad)), JSON.stringify(bad)).toMatch(message);
      expect(error(withBlocks(bad))).toMatch(/^Week 1, Tue, Nov 3 \(2026-11-03\)/);
    }
  });

  it("lists every session that needs fixing", () => {
    const plan = minimal();
    const sessions = (plan.weeks as { sessions: Record<string, unknown>[] }[])[0].sessions;
    sessions[0].distance_m = "8 km";
    sessions[1].kind = "swim";
    expect(parse(plan)).toEqual({
      error: expect.stringContaining("Tue, Nov 3"),
      errors: [expect.stringContaining("Tue, Nov 3"), expect.stringContaining("Wed, Nov 4")],
    });
  });

  it("writes a plan as a file that reads back unchanged", () => {
    const { plan } = parse(withBlocks(blocks)) as { plan: Plan };
    expect(parsePlan(planFile(plan))).toEqual({ plan });
    expect(parsePlan(planFile((parse(planJson) as { plan: Plan }).plan))).toEqual(parse(planJson));
  });

  it("cleans a plan of what the app adds to a run, and survives anything else", () => {
    const { plan } = parse(minimal()) as { plan: Plan };
    const run = { ...plan.weeks[0].sessions[0], added: true, planned_date: "2026-11-05", lined_up: true };
    expect(cleanPlan({ ...plan, weeks: [{ ...plan.weeks[0], sessions: [run, plan.weeks[0].sessions[1]] }] })).toEqual({ plan });
    for (const junk of [null, undefined, 5, "x", [], { weeks: [null] }]) expect(cleanPlan(junk)).toHaveProperty("error");
  });
});

describe("parseWorkout", () => {
  it("needs a distance only without steps, and checks every field", () => {
    expect(parseWorkout({ type: "easy", distance_m: 8000, blocks: [] })).toEqual({ workout: { type: "easy", distance_m: 8000 } });
    expect(parseWorkout({ type: "tempo", blocks: [{ label: "run", duration_s: 60 }] })).toHaveProperty("workout");
    for (const bad of [null, "x", {}, { type: "easy" }, { type: "jog", distance_m: 1 }, { type: "easy", distance_m: 8000, blocks: "x" }]) {
      expect(parseWorkout(bad)).toHaveProperty("error");
    }
  });
});
