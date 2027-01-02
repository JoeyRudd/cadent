import { describe, expect, it } from "vitest";

import planJson from "../../data/plan.json";
import type { Block, Plan, Run } from "./plan";
import { pacesFor, sizeBlocks, stepKind, stepTotals, totalled, unsizedStep } from "./steps";

const paces = { easy: 400, goal: 313 };

describe("stepKind", () => {
  it("reads a step's kind from its label, and takes anything else for a run", () => {
    expect(["Warm-up", "cooldown", "drills", "Strides", "recovery", "jog", "Rest", "walk"].map(stepKind)).toEqual([
      "warmup", "cooldown", "drills", "strides", "recovery", "recovery", "rest", "rest",
    ]);
    expect(["sub-threshold", "5K time trial", "restart", "HM pace"].map(stepKind)).toEqual(["run", "run", "run", "run"]);
  });
});

describe("stepTotals", () => {
  it("adds up distances exactly", () => {
    const blocks: Block[] = [{ label: "warm-up", distance_m: 2000 }, { label: "run", reps: 4, distance_m: 800, recovery_m: 200 }, { label: "cool-down", distance_m: 1500 }];
    // Three recoveries: they come between the reps.
    expect(stepTotals(blocks, paces)).toMatchObject({ distance_m: 2000 + 3200 + 600 + 1500, byTime: false });
  });

  it("works out distance from time at the step's pace, the goal pace, or the runner's easy pace", () => {
    expect(stepTotals([{ label: "tempo", duration_s: 350, pace_s_per_km: [340, 360] }], paces)).toEqual({ distance_m: 1000, duration_s: 350, byTime: true });
    expect(stepTotals([{ label: "HM pace", duration_s: 313 }], paces).distance_m).toBe(1000);
    expect(stepTotals([{ label: "warm-up", duration_s: 800 }], paces).distance_m).toBe(2000);
    expect(stepTotals([{ label: "rest", duration_s: 800 }], paces)).toMatchObject({ distance_m: 0, duration_s: 800 });
  });

  it("counts every step of a repeat, each time round", () => {
    const repeat: Block = { label: "repeat", reps: 3, steps: [{ label: "hard", distance_m: 1000, pace_s_per_km: [300, 300] }, { label: "recovery", distance_m: 400 }] };
    expect(stepTotals([repeat], paces).distance_m).toBe(4200);
  });

  it("counts a lap-button step by its estimate", () => {
    expect(stepTotals([{ label: "warm-up", distance_m: 1500, lap_button: true }], paces).distance_m).toBe(1500);
  });

  it("goes by whichever most of the run goes by", () => {
    const blocks: Block[] = [{ label: "warm-up", duration_s: 600 }, { label: "run", distance_m: 10000 }];
    expect(stepTotals(blocks, paces).byTime).toBe(false);
  });
});

describe("sizeBlocks", () => {
  it("gives every step of the shipped plan's workouts a length, changing none that has one", () => {
    const runs = (planJson as unknown as Plan).weeks.flatMap((w) => w.sessions).filter((s): s is Run => s.kind === "run" && !!s.blocks);
    expect(runs.length).toBeGreaterThan(20);
    for (const run of runs) {
      const sized = sizeBlocks(run, pacesFor(planJson as unknown as Plan));
      expect(unsizedStep(sized), run.date).toBeUndefined();
      expect(sized.map((b, i) => ({ ...run.blocks![i], ...(b.duration_s !== undefined && { duration_s: b.duration_s }) }))).toEqual(sized);
    }
  });

  it("finishes the run with the step left open", () => {
    const blocks: Block[] = [{ label: "warm-up", duration_s: 900 }, { label: "cool-down" }];
    expect(sizeBlocks({ distance_m: 8000, duration_s: 2100, blocks }, paces)[1].duration_s).toBe(1200);
    // Nothing left: five minutes all the same.
    expect(sizeBlocks({ distance_m: 1000, duration_s: 900, blocks }, paces)[1].duration_s).toBe(300);
  });
});

describe("totalled", () => {
  it("never keeps the distance it was given for a run with steps", () => {
    const run = { type: "long" as const, distance_m: 5000, duration_s: 10, blocks: [{ label: "run", distance_m: 30000 }] };
    expect(totalled(run, paces)).toEqual({ type: "long", distance_m: 30000, blocks: run.blocks });
    expect(totalled({ type: "easy", distance_m: 5000 }, paces)).toEqual({ type: "easy", distance_m: 5000 });
  });
});
