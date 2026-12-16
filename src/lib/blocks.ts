// A structured run's planned blocks lined up with the laps Garmin recorded. A watch following the
// workout ends a lap at each step, so the laps fit the blocks one for one: a lap per block, and per rep
// with a recovery lap between. When the count or the lengths don't fit, nothing is guessed.

import type { Lap } from "./activities";
import type { Block } from "./plan";
import { versusPace } from "./run";
import { paceOf } from "./week";

/** One lap of a block, and for a block with a target (pace, heart-rate ceiling), how it compared. */
export type BlockLap = {
  lap: Lap;
  pace_s_per_km: number | null;
  pace?: "fast" | "on" | "slow";
  hr?: "under" | "over";
};

/** A block and its laps: one, or one per rep with the recoveries left out. */
export type BlockLaps = { block: Block; laps: BlockLap[] };

/** How far a lap may be from its step's planned length and still count as that step: a quarter, or 30 s / 200 m. */
const SLACK = 0.25;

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

/**
 * The laps of each block, or undefined when they can't be matched with confidence: the lap count doesn't
 * fit the blocks, a lap is far from its step's planned time or distance, or more than one reading fits.
 * A recovery after a block's last rep is optional, since some watches record it and some don't.
 */
export function matchBlocks(blocks: Block[], laps: Lap[]): BlockLaps[] | undefined {
  if (blocks.length === 0 || laps.length < 2) return undefined;
  // Blocks whose reps have recoveries: each may or may not end on one.
  const optional = blocks.flatMap((b, n) => (b.reps && b.recovery_s ? [n] : []));
  let found: BlockLaps[] | undefined;
  for (let mask = 0; mask < 2 ** optional.length; mask++) {
    const reading = read(blocks, laps, new Set(optional.filter((_, i) => mask & (2 ** i))));
    if (!reading) continue;
    // A second reading that fits: the laps could be either, so neither.
    if (found) return undefined;
    found = reading;
  }
  return found;
}

/** One reading of the laps, with a recovery after the last rep of the blocks in `trailing`; undefined if it doesn't fit. */
function read(blocks: Block[], laps: Lap[], trailing: Set<number>): BlockLaps[] | undefined {
  const result: BlockLaps[] = [];
  let next = 0;
  for (const [n, block] of blocks.entries()) {
    const reps = block.reps ?? 1;
    const mine: BlockLap[] = [];
    for (let rep = 0; rep < reps; rep++) {
      const lap = laps[next++];
      if (!lap || !fits(block.duration_s, lap.duration_s, 30) || !fits(block.distance_m, lap.distance_m, 200)) return undefined;
      mine.push(judge(block, lap));
      // The recovery jog between reps: its length isn't checked, as a watch counts standing still differently.
      if (block.recovery_s && (rep < reps - 1 || trailing.has(n))) next++;
    }
    result.push({ block, laps: mine });
  }
  return next === laps.length ? result : undefined;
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
