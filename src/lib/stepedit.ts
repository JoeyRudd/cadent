// Changing a workout's steps in the editor. Pure, for the browser: the server checks and adds up what it's sent.

import type { Workout } from "./planfile";
import type { Block } from "./plan";
import { stepKind, type Paces, type StepKind } from "./steps";

/** A step's place: its block, then its place inside a repeat. */
export type StepPath = readonly [block: number, step?: number];

/** What the editor calls each kind, as plans write it: the label is what says a step's kind (stepKind). */
export const KIND_LABELS: Record<StepKind, string> = {
  warmup: "warm-up",
  run: "run",
  recovery: "recovery",
  rest: "rest",
  cooldown: "cool-down",
  drills: "drills",
  strides: "strides",
};

/** `value` without the fields named. */
export function without<T extends object, K extends keyof T>(value: T, ...keys: K[]): Omit<T, K> {
  const rest = { ...value };
  for (const key of keys) delete rest[key];
  return rest;
}

/** Whether a block is shown as a repeat: several steps, or one done several times. */
export const isRepeat = (block: Block) => block.steps !== undefined || block.reps !== undefined;

/** The steps inside a repeat. One written as a single block ("4 × 6 min") is its own only step. */
export function stepsIn(block: Block): Block[] {
  return block.steps ?? [without(block, "reps", "recovery_s", "recovery_m")];
}

/** `block` holding `steps`. One written as a single block stays so while it has one step, so its name and laps read as before. */
function withSteps(block: Block, steps: Block[]): Block {
  const { reps, recovery_s, recovery_m } = block;
  const own = { reps, ...(recovery_s !== undefined && { recovery_s }), ...(recovery_m !== undefined && { recovery_m }) };
  if (!block.steps && steps.length === 1) return { ...steps[0], ...own };
  return { label: block.steps ? block.label : "repeat", ...own, steps };
}

const replaced = <T>(list: T[], at: number, ...by: T[]) => [...list.slice(0, at), ...by, ...list.slice(at + 1)];

export function stepAt(blocks: Block[], [i, j]: StepPath): Block | undefined {
  return j === undefined ? blocks[i] : blocks[i] && stepsIn(blocks[i])[j];
}

/** `blocks` with the step at `path` replaced by `by`: none deletes it, two duplicate it. A repeat left empty goes too. */
export function putStep(blocks: Block[], [i, j]: StepPath, ...by: Block[]): Block[] {
  if (j === undefined) return replaced(blocks, i, ...by);
  const steps = replaced(stepsIn(blocks[i]), j, ...by);
  return steps.length ? replaced(blocks, i, withSteps(blocks[i], steps)) : replaced(blocks, i);
}

/** `blocks` with a step moved within its own list: the workout's, or with `inside` that repeat's. */
export function moveStep(blocks: Block[], from: number, to: number, inside?: number): Block[] {
  const list = [...(inside === undefined ? blocks : stepsIn(blocks[inside]))];
  list.splice(to, 0, ...list.splice(from, 1));
  return inside === undefined ? list : replaced(blocks, inside, withSteps(blocks[inside], list));
}

/** `blocks` with `step` at the end of the repeat `inside`, or of the workout before its cool-down, and where it went. */
export function addStep(blocks: Block[], step: Block, inside?: number): { blocks: Block[]; path: StepPath } {
  if (inside !== undefined) {
    const steps = stepsIn(blocks[inside]);
    return { blocks: replaced(blocks, inside, withSteps(blocks[inside], [...steps, step])), path: [inside, steps.length] };
  }
  const last = blocks.at(-1);
  const at = last && stepKind(last.label) === "cooldown" ? blocks.length - 1 : blocks.length;
  return { blocks: [...blocks.slice(0, at), step, ...blocks.slice(at)], path: [at] };
}

export const NEW_STEP: Block = { label: "run", duration_s: 300 };
export const NEW_REPEAT: Block = { label: "repeat", reps: 4, steps: [{ label: "run", duration_s: 180 }, { label: "recovery", duration_s: 60 }] };

/** A run without steps as its own first step, for adding others to. */
export function asSteps({ distance_m, duration_s, zone, pace_s_per_km: pace }: Workout): Block[] {
  return [
    {
      label: "run",
      ...(duration_s === undefined ? { distance_m } : { duration_s }),
      ...(pace === undefined ? zone !== undefined && { zone } : { pace_s_per_km: typeof pace === "number" ? [pace, pace] : pace }),
    },
  ];
}

/** Seconds per metre for a plain run's length: its own pace, so going back to a length it had gives exactly that. From steps, the runner's easy pace. */
export function plainPace(start: Workout, paces: Paces): number {
  return start.duration_s === undefined || start.blocks ? paces.easy / 1000 : start.duration_s / start.distance_m;
}

/**
 * `workout` with `blocks`; `start` is how the editor opened it. A plain run given steps hands its zone and pace to
 * them, so the whole run isn't held to them. Left with only the step asSteps made, it's that plain run again.
 */
export function withBlocks(workout: Workout, blocks: Block[], start: Workout, paces: Paces): Workout {
  const [only] = blocks;
  const target = (step: Block) => sameKey(without(step, "distance_m", "duration_s"));
  if (only && (blocks.length > 1 || start.blocks || target(only) !== target(asSteps(start)[0]))) {
    return { ...(start.blocks ? workout : without(workout, "zone", "pace_s_per_km")), blocks };
  }
  const pace = plainPace(start, paces);
  // The last step deleted: a short easy run, never nothing.
  const { distance_m, duration_s } = only ?? { duration_s: 1800 };
  const metres = distance_m ?? Math.round(duration_s! / pace);
  // A run that went by time still does.
  const seconds = duration_s ?? (start.duration_s === undefined ? undefined : Math.round(metres * pace));
  const { zone, pace_s_per_km } = start;
  return {
    ...without(workout, "blocks", "distance_m", "duration_s"),
    distance_m: metres,
    ...(seconds !== undefined && { duration_s: seconds }),
    ...(zone !== undefined && { zone }),
    ...(pace_s_per_km !== undefined && { pace_s_per_km }),
  };
}

/** Every step in the order it's run, repeats written out, with the recovery between them. */
export function unrolled(blocks: Block[]): Block[] {
  return blocks.flatMap((block) => {
    if (!isRepeat(block)) return [block];
    const { reps = 1, recovery_s, recovery_m } = block;
    const between: Block[] = recovery_s || recovery_m ? [{ label: "recovery", duration_s: recovery_s, distance_m: recovery_m }] : [];
    return Array.from({ length: reps }, (_, n) => [...(n > 0 ? between : []), ...stepsIn(block)]).flat();
  });
}

/** The same text for the same value, whatever order its fields are in: for telling whether anything was changed. */
export function sameKey(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
}
