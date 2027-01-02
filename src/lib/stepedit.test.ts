import { describe, expect, it } from "vitest";

import type { Block } from "./plan";
import type { Workout } from "./planfile";
import { addStep, asSteps, moveStep, NEW_REPEAT, NEW_STEP, putStep, sameKey, stepAt, stepsIn, unrolled, withBlocks } from "./stepedit";
import { stepTotals } from "./steps";

const PACES = { easy: 400 };
const WARM: Block = { label: "warm-up", duration_s: 900 };
const COOL: Block = { label: "cool-down", duration_s: 600 };
/** A repeat the way plans write it: one block done several times. */
const THRESHOLD: Block = { label: "sub-threshold", reps: 4, duration_s: 360, pace_s_per_km: [340, 355], recovery_s: 60 };

describe("putStep", () => {
  it("changes a single-block repeat's step and keeps it one block, so its name and laps read as before", () => {
    const step = stepAt([WARM, THRESHOLD], [1, 0])!;
    expect(step).toEqual({ label: "sub-threshold", duration_s: 360, pace_s_per_km: [340, 355] });
    expect(putStep([WARM, THRESHOLD], [1, 0], { ...step, duration_s: 480 })[1]).toEqual({ ...THRESHOLD, duration_s: 480 });
  });

  it("deletes, duplicates, and takes a repeat left empty with it", () => {
    expect(putStep([WARM, COOL], [0])).toEqual([COOL]);
    expect(putStep([WARM], [0], WARM, WARM)).toEqual([WARM, WARM]);
    expect(putStep([WARM, THRESHOLD], [1, 0])).toEqual([WARM]);
    expect(putStep([NEW_REPEAT], [0, 1])[0].steps).toEqual([{ label: "run", duration_s: 180 }]);
  });
});

describe("addStep", () => {
  it("goes before the cool-down, or at the end without one", () => {
    expect(addStep([WARM, COOL], NEW_STEP)).toEqual({ blocks: [WARM, NEW_STEP, COOL], path: [1] });
    expect(addStep([WARM], NEW_STEP)).toEqual({ blocks: [WARM, NEW_STEP], path: [1] });
  });

  it("gives a single-block repeat steps, without changing how long it was", () => {
    const { blocks, path } = addStep([THRESHOLD], NEW_STEP, 0);
    expect(path).toEqual([0, 1]);
    expect(blocks[0]).toMatchObject({ label: "repeat", reps: 4, recovery_s: 60 });
    expect(stepsIn(blocks[0])).toHaveLength(2);
    expect(stepTotals(blocks, PACES).duration_s).toBe(stepTotals([THRESHOLD], PACES).duration_s + 4 * 300);
  });
});

describe("moveStep", () => {
  it("moves within the workout or within a repeat", () => {
    expect(moveStep([WARM, THRESHOLD, COOL], 2, 0)).toEqual([COOL, WARM, THRESHOLD]);
    expect(moveStep([NEW_REPEAT], 0, 1, 0)[0].steps!.map((s) => s.label)).toEqual(["recovery", "run"]);
  });
});

describe("withBlocks", () => {
  const plain: Workout = { type: "easy", distance_m: 8000, duration_s: 3300, zone: "z2" };

  it("is the plain run again, unchanged, once what was added is deleted", () => {
    for (const run of [plain, { type: "easy", distance_m: 8000 } as Workout, { ...plain, zone: undefined, pace_s_per_km: 405 }]) {
      const { blocks } = addStep(asSteps(run), NEW_REPEAT);
      const stepped = withBlocks(run, blocks, run, PACES);
      expect(stepped.blocks).toHaveLength(2);
      expect(sameKey(withBlocks(stepped, putStep(blocks, [1]), run, PACES))).toBe(sameKey(run));
    }
  });

  it("hands the run's own zone to its first step, so a hard repeat isn't judged by it", () => {
    const stepped = withBlocks(plain, addStep(asSteps(plain), NEW_REPEAT).blocks, plain, PACES);
    expect(stepped).not.toHaveProperty("zone");
    expect(stepped.blocks![0]).toMatchObject({ zone: "z2" });
  });

  it("still goes by time when its one step was switched to a distance", () => {
    expect(withBlocks(plain, [{ label: "run", distance_m: 4000, zone: "z2" }], plain, PACES)).toEqual({ ...plain, distance_m: 4000, duration_s: 1650 });
  });

  it("keeps a lone step that says more than a length, and never leaves nothing", () => {
    expect(withBlocks(plain, [{ label: "run", duration_s: 3300, pace_s_per_km: [340, 355] }], plain, PACES).blocks).toHaveLength(1);
    const empty = withBlocks({ ...plain, blocks: [WARM] }, [], { ...plain, blocks: [WARM] }, PACES);
    expect(empty).toEqual({ type: "easy", zone: "z2", distance_m: 4500, duration_s: 1800 });
  });
});

it("unrolled writes repeats out with the recovery between them only", () => {
  expect(unrolled([WARM, THRESHOLD]).map((s) => s.label)).toEqual(["warm-up", ...Array(3).fill(["sub-threshold", "recovery"]).flat(), "sub-threshold"]);
  expect(stepTotals(unrolled([WARM, THRESHOLD]), PACES).duration_s).toBe(stepTotals([WARM, THRESHOLD], PACES).duration_s);
});
