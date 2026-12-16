import { describe, expect, it } from "vitest";

import type { Lap } from "./activities";
import { inRange, matchBlocks, repsSummary } from "./blocks";
import type { Block } from "./plan";

const lap = (distance_m: number, duration_s: number, avg_hr: number | null = null): Lap => ({
  distance_m,
  duration_s,
  avg_hr,
  max_hr: null,
  elev_gain_m: null,
  cadence_spm: null,
});

// The tempo the plan writes: warm-up 15 min, drills 5 min, 3 × 11 min at 5:40–5:55 under 175 bpm, cool-down.
const tempo: Block[] = [
  { label: "warm-up", duration_s: 900, zone: "z2" },
  { label: "drills", duration_s: 300 },
  { label: "sub-threshold", reps: 3, duration_s: 660, pace_s_per_km: [340, 355], recovery_s: 120, hr_ceiling: 175 },
  { label: "cool-down", zone: "z2" },
];

const warmUp = lap(2300, 905, 140);
const drills = lap(600, 298, 132);
const rest = lap(250, 118, 150);
const coolDown = lap(1500, 600, 148);
// 11 min at 5:46, 5:50 (but HR over), and 6:05 (slow).
const reps = [lap(1908, 660, 166), lap(1886, 660, 178), lap(1808, 660, 170)];

describe("matchBlocks", () => {
  it("lines each block up with its laps, leaving the recoveries out", () => {
    const matched = matchBlocks(tempo, [warmUp, drills, reps[0], rest, reps[1], rest, reps[2], coolDown]);
    expect(matched?.map((b) => b.laps.map((l) => l.lap))).toEqual([[warmUp], [drills], reps, [coolDown]]);
  });

  it("judges each rep's pace and heart rate against its targets", () => {
    const matched = matchBlocks(tempo, [warmUp, drills, reps[0], rest, reps[1], rest, reps[2], coolDown])!;
    expect(matched[2].laps.map((l) => ({ pace_s_per_km: l.pace_s_per_km, pace: l.pace, hr: l.hr, inRange: inRange(l) }))).toEqual([
      { pace_s_per_km: 346, pace: "on", hr: "under", inRange: true },
      { pace_s_per_km: 350, pace: "on", hr: "over", inRange: false },
      { pace_s_per_km: 365, pace: "slow", hr: "under", inRange: false },
    ]);
    // Blocks without a target aren't judged.
    expect(inRange(matched[0].laps[0])).toBeUndefined();
    expect(repsSummary(matched)).toBe("1 of 3 reps in range");
  });

  it("takes a recovery after the last rep too", () => {
    const matched = matchBlocks(tempo, [warmUp, drills, reps[0], rest, reps[1], rest, reps[2], rest, coolDown]);
    expect(matched?.[3].laps[0].lap).toBe(coolDown);
  });

  it("judges on pace alone when the watch has no heart rate", () => {
    const matched = matchBlocks(tempo, [warmUp, drills, lap(1908, 660), rest, lap(1900, 660), rest, lap(1890, 660), coolDown])!;
    expect(repsSummary(matched)).toBe("All 3 reps in range");
    expect(matched[2].laps[0].hr).toBeUndefined();
  });

  it("doesn't guess when the lap count doesn't fit the blocks", () => {
    // Auto-lap every kilometre: 10 laps for a structure of 8.
    expect(matchBlocks(tempo, Array.from({ length: 10 }, () => lap(1000, 350)))).toBeUndefined();
    // A rep stopped early: one lap short.
    expect(matchBlocks(tempo, [warmUp, drills, reps[0], rest, reps[1], rest, coolDown])).toBeUndefined();
  });

  it("doesn't guess when a lap is far from its step's length", () => {
    // Eight laps, but the "warm-up" is 5 minutes: these aren't the workout's steps.
    expect(matchBlocks(tempo, [lap(800, 300), drills, reps[0], rest, reps[1], rest, reps[2], coolDown])).toBeUndefined();
  });

  it("checks distance for blocks set in metres", () => {
    const blocks: Block[] = [
      { label: "warm-up", distance_m: 2000 },
      { label: "5K time trial", distance_m: 5000, pace_s_per_km: [270, 285] },
      { label: "cool-down" },
    ];
    const trial = lap(5010, 1400, 172);
    const matched = matchBlocks(blocks, [lap(2000, 780), trial, lap(1500, 600)]);
    expect(matched?.[1].laps[0]).toMatchObject({ lap: trial, pace: "on" });
    expect(repsSummary(matched!)).toBe("In range");
    expect(matchBlocks(blocks, [lap(2000, 780), lap(3000, 840), lap(1500, 600)])).toBeUndefined();
  });

  it("doesn't guess when the laps could be read two ways", () => {
    // Two rep blocks with recoveries as long as the reps, and one spare lap: it could be a recovery after
    // either block's last rep.
    const blocks: Block[] = [
      { label: "warm-up", duration_s: 600 },
      { label: "fast", reps: 2, duration_s: 120, recovery_s: 120 },
      { label: "faster", reps: 2, duration_s: 120, recovery_s: 120 },
      { label: "cool-down" },
    ];
    const two = Array.from({ length: 7 }, () => lap(400, 120));
    expect(matchBlocks(blocks, [lap(1500, 600), ...two, lap(1000, 400)])).toBeUndefined();
  });

  it("needs blocks and more than one lap", () => {
    expect(matchBlocks([], [warmUp, coolDown])).toBeUndefined();
    expect(matchBlocks(tempo, [lap(9000, 3200)])).toBeUndefined();
  });
});

describe("repsSummary", () => {
  it("says nothing when no block has a target", () => {
    const matched = matchBlocks([{ label: "easy", duration_s: 900 }, { label: "strides", reps: 2 }], [warmUp, lap(100, 20), lap(100, 20)]);
    expect(matched).toBeDefined();
    expect(repsSummary(matched!)).toBeUndefined();
  });
});
