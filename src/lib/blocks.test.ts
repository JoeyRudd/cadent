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

describe("matchBlocks with repeats of several steps", () => {
  const recovery = lap(260, 120);
  const [hard, float] = [lap(600, 180, 170), lap(450, 180, 150)];
  const repeat: Block = {
    label: "repeat",
    reps: 3,
    steps: [
      { label: "hard", duration_s: 180, pace_s_per_km: [290, 310] },
      { label: "steady", duration_s: 180, hr_ceiling: 145 },
      { label: "recovery", duration_s: 120 },
    ],
  };
  const blocks: Block[] = [{ label: "warm-up", duration_s: 900 }, repeat, { label: "cool-down", duration_s: 600 }];
  const round = [hard, float, recovery];

  it("gives each step its own laps, and the repeat all but the recoveries", () => {
    const matched = matchBlocks(blocks, [warmUp, ...round, ...round, ...round, coolDown])!;
    expect(matched[1].laps.map((l) => l.lap)).toEqual([hard, float, hard, float, hard, float]);
    expect(matched[1].steps!.map((s) => s.laps.map((l) => l.lap))).toEqual([[hard, hard, hard], [float, float, float], [recovery, recovery, recovery]]);
    expect(matched[1].laps.slice(0, 2)).toMatchObject([{ pace: "on" }, { hr: "over" }]);
    expect(repsSummary(matched)).toBe("3 of 6 reps in range");
    expect(matched[2].laps[0].lap).toBe(coolDown);
  });

  it("lets the watch leave out the recovery that ends the repeat", () => {
    const matched = matchBlocks(blocks, [warmUp, ...round, ...round, hard, float, coolDown])!;
    expect(matched[1].steps![2].laps).toHaveLength(2);
    expect(matched[2].laps[0].lap).toBe(coolDown);
  });

  it("doesn't guess when a step is missing or out of place", () => {
    expect(matchBlocks(blocks, [warmUp, ...round, hard, recovery, ...round, coolDown])).toBeUndefined();
    expect(matchBlocks(blocks, [warmUp, ...round, ...round, coolDown])).toBeUndefined();
    expect(matchBlocks(blocks, Array.from({ length: 11 }, () => lap(1000, 390)))).toBeUndefined();
  });

  it("checks a recovery by distance", () => {
    const reps: Block[] = [{ label: "reps", reps: 2, distance_m: 1000, recovery_m: 400 }, { label: "cool-down", distance_m: 2000 }];
    const [rep, jog, down] = [lap(1000, 300), lap(400, 200), lap(2000, 800)];
    expect(matchBlocks(reps, [rep, jog, rep, down])?.[0].laps).toHaveLength(2);
    expect(matchBlocks(reps, [rep, lap(1000, 400), rep, down])).toBeUndefined();
  });

  it("allows a lap-button step a loose estimate, but not any length", () => {
    const open: Block[] = [{ label: "warm-up", duration_s: 600, lap_button: true }, { label: "tempo", duration_s: 1200 }];
    const tempoLap = lap(3400, 1200);
    expect(matchBlocks(open, [lap(2500, 1100), tempoLap])).toBeDefined();
    expect(matchBlocks(open, [lap(200, 60), tempoLap])).toBeUndefined();
  });

  it("answers quickly for a plan built to be slow", () => {
    const many: Block[] = Array.from({ length: 50 }, () => ({ label: "x", reps: 1000, recovery_s: 1 }));
    expect(matchBlocks(many, Array.from({ length: 300 }, () => lap(10, 1)))).toBeUndefined();
    const ones: Block[] = Array.from({ length: 50 }, () => ({ label: "x", reps: 1, recovery_s: 1 }));
    expect(matchBlocks(ones, Array.from({ length: 75 }, () => lap(10, 1)))).toBeUndefined();
  });
});

describe("repsSummary", () => {
  it("says nothing when no block has a target", () => {
    const matched = matchBlocks([{ label: "easy", duration_s: 900 }, { label: "strides", reps: 2 }], [warmUp, lap(100, 20), lap(100, 20)]);
    expect(matched).toBeDefined();
    expect(repsSummary(matched!)).toBeUndefined();
  });
});
