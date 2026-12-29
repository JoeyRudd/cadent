// A workout's steps added up: how far a run goes and how long it takes. The safety rules read a run's
// distance, so whenever steps are saved the server works it out here and ignores what the browser says.
// Pure, so the editor can use it too for a total that updates as you go.

import type { Workout } from "./planfile";
import { goalPace, type Block, type Plan } from "./plan";
import { ESTIMATE_PACE_S_PER_KM } from "./week";

export type StepKind = "warmup" | "run" | "recovery" | "rest" | "cooldown" | "drills" | "strides";

const KINDS: [StepKind, RegExp][] = [
  ["warmup", /^warm/i],
  ["cooldown", /^cool/i],
  ["drills", /^drill/i],
  ["strides", /^stride/i],
  ["recovery", /^(recover|jog|easy jog|float)/i],
  ["rest", /^(rest|stand|walk)\b/i],
];

/** What a step is, from its label: the format has no field for it. Anything unrecognised is a run. */
export function stepKind(label: string): StepKind {
  return KINDS.find(([, pattern]) => pattern.test(label.trim()))?.[0] ?? "run";
}

/** The paces to work out a step without a target from, in seconds per km. `goal` is for one named after it ("HM pace"). */
export type Paces = { easy: number; goal?: number };

/** `plan`'s goal pace beside the runner's own easy pace, or the app's estimate of one. */
export function pacesFor(plan: Plan | undefined, easy = ESTIMATE_PACE_S_PER_KM): Paces {
  // A treadmill or GPS slip can leave an average nobody runs at.
  return { easy: Math.min(Math.max(easy, 180), 900), ...(plan && { goal: goalPace(plan) }) };
}

const GOAL_PACE = /^(hm|half|marathon|race|goal) pace$/i;
const DRILLS_S_PER_KM = 600;

function paceFor(step: Block, { easy, goal }: Paces): number {
  if (step.pace_s_per_km) return (step.pace_s_per_km[0] + step.pace_s_per_km[1]) / 2;
  if (goal && GOAL_PACE.test(step.label)) return goal;
  switch (stepKind(step.label)) {
    case "recovery":
    case "rest":
      return easy * 1.15;
    case "drills":
      return DRILLS_S_PER_KM;
    case "strides":
      return easy * 0.7;
    default:
      return easy;
  }
}

/** `timed_s` is the part of `duration_s` spent in steps that go by time. */
type Sum = { distance_m: number; duration_s: number; timed_s: number };

const plus = (a: Sum, b: Sum, times = 1): Sum => ({
  distance_m: a.distance_m + b.distance_m * times,
  duration_s: a.duration_s + b.duration_s * times,
  timed_s: a.timed_s + b.timed_s * times,
});
const NOTHING: Sum = { distance_m: 0, duration_s: 0, timed_s: 0 };

function one(step: Block, paces: Paces): Sum {
  const pace = paceFor(step, paces);
  const { distance_m, duration_s } = step;
  // Resting is standing still, unless the step says how far to go.
  const covered = stepKind(step.label) === "rest" ? 0 : ((duration_s ?? 0) / pace) * 1000;
  const time = duration_s ?? ((distance_m ?? 0) / 1000) * pace;
  return { distance_m: distance_m ?? covered, duration_s: time, timed_s: distance_m === undefined ? time : 0 };
}

function sum(blocks: Block[], paces: Paces): Sum {
  return blocks.reduce((total, block) => {
    const reps = block.reps ?? 1;
    const recovery = one({ label: "recovery", duration_s: block.recovery_s, distance_m: block.recovery_m }, paces);
    const rep = block.steps ? sum(block.steps, paces) : one(block, paces);
    return plus(plus(total, rep, reps), recovery, Math.max(reps - 1, 0));
  }, NOTHING);
}

export type Totals = {
  distance_m: number;
  duration_s: number;
  /** At least half of it goes by time, so the run is judged on time (statusOf in week.ts). */
  byTime: boolean;
};

/** A run's distance and time from its steps, in whole metres and seconds. A step with no length counts as nothing: see sizeBlocks. */
export function stepTotals(blocks: Block[], paces: Paces): Totals {
  const { distance_m, duration_s, timed_s } = sum(blocks, paces);
  return { distance_m: Math.round(distance_m), duration_s: Math.round(duration_s), byTime: timed_s * 2 >= duration_s };
}

const unsized = (step: Block) => !step.steps && step.distance_m === undefined && step.duration_s === undefined;

/** The first step with neither a time nor a distance, repeats included. */
export function unsizedStep(blocks: Block[]): Block | undefined {
  return blocks.flatMap((b) => b.steps ?? [b]).find(unsized);
}

/** Why a workout with `step` in it can't be saved. */
export function noLength(step: Block): string {
  return `Give "${step.label}" a time or a distance.`;
}

const USUAL_S: Partial<Record<StepKind, number>> = { drills: 300, strides: 20, recovery: 60, rest: 60 };
const LEAST_S = 300;

/**
 * `run`'s blocks with a time for each step that has no length, as plans leave the cool-down ("to finish"):
 * what's left of the run, shared out, and at least 5 minutes. What the editor opens a workout with.
 */
export function sizeBlocks(run: Pick<Workout, "distance_m" | "duration_s" | "blocks">, paces: Paces): Block[] {
  const fill = (blocks: Block[], open: number | undefined): Block[] =>
    blocks.map((b) => {
      if (b.steps) return { ...b, steps: fill(b.steps, open) };
      const duration_s = unsized(b) ? (USUAL_S[stepKind(b.label)] ?? open) : undefined;
      return duration_s === undefined ? b : { ...b, duration_s };
    });
  const blocks = fill(run.blocks ?? [], undefined);
  const open = blocks.flatMap((b) => (b.steps ?? [b]).filter(unsized).map(() => b.reps ?? 1)).reduce((n, reps) => n + reps, 0);
  if (open === 0) return blocks;
  const known = sum(blocks, paces);
  const left = run.duration_s !== undefined ? run.duration_s - known.duration_s : ((run.distance_m - known.distance_m) / 1000) * paces.easy;
  return fill(blocks, Math.max(LEAST_S, Math.round(left / open / 60) * 60));
}

/** `workout` with its distance, and its time if it goes by time, worked out from its steps. One without steps is left as it is. */
export function totalled(workout: Workout, paces: Paces): Workout {
  if (!workout.blocks?.length) return workout;
  const blocks = sizeBlocks(workout, paces);
  const { distance_m, duration_s, byTime } = stepTotals(blocks, paces);
  const { type, zone, pace_s_per_km, extras } = workout;
  return {
    type,
    distance_m,
    ...(byTime && { duration_s }),
    ...(zone !== undefined && { zone }),
    ...(pace_s_per_km !== undefined && { pace_s_per_km }),
    ...(extras && { extras }),
    blocks,
  };
}
