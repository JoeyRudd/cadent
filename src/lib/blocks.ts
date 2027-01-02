// A structured run's planned blocks lined up with the laps Garmin recorded. A watch following the
// workout ends a lap at each step, so the laps fit the blocks one for one: a lap per block, and per rep
// with a recovery lap between; for a repeat of several steps, a lap per step each time round. When the
// count or the lengths don't fit, nothing is guessed.

import type { Lap } from "./activities";
import type { Block } from "./plan";
import { versusPace } from "./run";
import { stepKind } from "./steps";
import { paceOf } from "./week";

/** One lap of a block, and for a block with a target (pace, heart-rate ceiling), how it compared. */
export type BlockLap = {
  lap: Lap;
  pace_s_per_km: number | null;
  pace?: "fast" | "on" | "slow";
  hr?: "under" | "over";
};

/** A block and its laps: one, or one per rep with the recoveries left out. For a repeat, `steps` has each step's own laps, recoveries too. */
export type BlockLaps = { block: Block; laps: BlockLap[]; steps?: BlockLaps[] };

/** How far a lap may be from its step's planned length and still count as that step: a quarter, or 30 s / 200 m. */
const SLACK = 0.25;
/** A step ended by the lap button has only an estimate, so its lap may be up to this many times longer or shorter. */
const LAP_BUTTON_SLACK = 3;

function fits(planned: number | undefined, actual: number, least: number): boolean {
  return planned === undefined || Math.abs(actual - planned) <= Math.max(planned * SLACK, least);
}

function judge(block: Block, lap: Lap): BlockLap {
  const pace_s_per_km = paceOf(lap.distance_m, lap.duration_s);
  const result: BlockLap = { lap, pace_s_per_km };
  if (block.pace_s_per_km && pace_s_per_km !== null) result.pace = versusPace(block.pace_s_per_km, pace_s_per_km);
  if (block.hr_ceiling && lap.avg_hr !== null) result.hr = lap.avg_hr < block.hr_ceiling ? "under" : "over";
  return result;
}

/** Whether a lap was within its block's targets; undefined when it had none to judge against. */
export function inRange({ pace, hr }: BlockLap): boolean | undefined {
  if (!pace && !hr) return undefined;
  return (pace === undefined || pace === "on") && hr !== "over";
}

/** One lap the workout expects. `step` is its place in a repeat's steps, or -1 for the recovery between reps. */
type Slot = { block: number; step?: number; planned: Block; recovery: boolean; optional: boolean };

function fitsSlot({ planned, recovery }: Slot, lap: Lap): boolean {
  if (planned.lap_button) {
    const near = (estimate: number | undefined, actual: number) =>
      estimate === undefined || (actual * LAP_BUTTON_SLACK >= estimate && actual <= estimate * LAP_BUTTON_SLACK);
    return near(planned.duration_s, lap.duration_s) && near(planned.distance_m, lap.distance_m);
  }
  // A recovery's time isn't checked, as a watch counts standing still differently. Its distance is.
  return (recovery || fits(planned.duration_s, lap.duration_s, 30)) && fits(planned.distance_m, lap.distance_m, 200);
}

/** The laps the blocks expect, in order, or undefined once there are more than `most` that can't be left out. */
function slotsOf(blocks: Block[], most: number): Slot[] | undefined {
  const slots: Slot[] = [];
  let needed = 0;
  const add = (slot: Slot) => {
    slots.push(slot);
    if (!slot.optional) needed++;
  };
  for (const [block, b] of blocks.entries()) {
    const reps = b.reps ?? 1;
    const between = b.recovery_s || b.recovery_m ? { label: "recovery", duration_s: b.recovery_s, distance_m: b.recovery_m } : undefined;
    for (let rep = 0; rep < reps; rep++) {
      if (needed > most) return undefined;
      const last = rep >= reps - 1;
      if (b.steps) {
        for (const [step, planned] of b.steps.entries()) {
          const recovery = ["recovery", "rest"].includes(stepKind(planned.label));
          // The one that would end the whole repeat: some watches skip it.
          add({ block, step, planned, recovery, optional: last && recovery && step > 0 && step === b.steps.length - 1 });
        }
      } else add({ block, planned: b, recovery: false, optional: false });
      if (between && (!last || b.reps)) add({ block, step: -1, planned: between, recovery: true, optional: last });
    }
  }
  return needed > most ? undefined : slots;
}

/**
 * The laps of each block, or undefined when they can't be matched with confidence: the lap count doesn't
 * fit the blocks, a lap is far from its step's planned time or distance, or more than one reading fits.
 * A recovery after a block's last rep is optional, since some watches record it and some don't.
 */
export function matchBlocks(blocks: Block[], laps: Lap[]): BlockLaps[] | undefined {
  if (blocks.length === 0 || laps.length < 2) return undefined;
  const slots = slotsOf(blocks, laps.length);
  if (!slots) return undefined;

  // How many ways the slots from `s` on can take exactly the laps from `l` on, counted from the end. Two is
  // enough to know the laps could be read either way, so neither.
  const ways = Array.from({ length: slots.length + 1 }, () => new Array<number>(laps.length + 1).fill(0));
  ways[slots.length][laps.length] = 1;
  const takes = (s: number, l: number) => (l < laps.length && fitsSlot(slots[s], laps[l]) ? ways[s + 1][l + 1] : 0);
  for (let s = slots.length - 1; s >= 0; s--) {
    for (let l = laps.length; l >= 0; l--) ways[s][l] = Math.min(2, takes(s, l) + (slots[s].optional ? ways[s + 1][l] : 0));
  }
  if (ways[0][0] !== 1) return undefined;

  const result = blocks.map((block): BlockLaps => ({ block, laps: [], ...(block.steps && { steps: block.steps.map((b) => ({ block: b, laps: [] })) }) }));
  let l = 0;
  for (const [s, slot] of slots.entries()) {
    if (takes(s, l) === 0) continue;
    const lap = judge(slot.planned, laps[l++]);
    if (!slot.recovery) result[slot.block].laps.push(lap);
    if (slot.step !== undefined && slot.step >= 0) result[slot.block].steps![slot.step].laps.push(lap);
  }
  return result;
}

/** The laps that had a target, in a few gentle words: "2 of 3 reps in range", "All 3 reps in range". Undefined with none. */
export function repsSummary(matched: BlockLaps[]): string | undefined {
  const judged = matched.flatMap((b) => b.laps.map(inRange)).filter((r) => r !== undefined);
  if (judged.length === 0) return undefined;
  const hit = judged.filter(Boolean).length;
  if (judged.length === 1) return hit ? "In range" : "Just outside the range, that's fine";
  if (hit === judged.length) return `All ${hit} reps in range`;
  return `${hit} of ${judged.length} reps in range`;
}
