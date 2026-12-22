// One night from falling asleep to waking, as the sync stores it. Pure: the chart uses it in the browser.

/** Garmin's sleep stages, from lightest to deepest: the order they're drawn in. */
export const STAGES = ["awake", "rem", "light", "deep"] as const;
export type Stage = (typeof STAGES)[number];

/** A reading at a time, in epoch seconds. */
export type Reading = [t_s: number, value: number];

/** One night from falling asleep to waking, times in epoch seconds. Any list can be empty. */
export type Night = {
  start_s: number;
  end_s: number;
  stages: [start_s: number, end_s: number, stage: Stage][];
  hr: Reading[];
  hrv: Reading[];
};

/** Seconds spent in each stage. */
export function stageTimes(stages: Night["stages"]): Record<Stage, number> {
  const times = { awake: 0, rem: 0, light: 0, deep: 0 };
  for (const [start, end, stage] of stages) times[stage] += end - start;
  return times;
}

/** The reading closest to `t_s`, or undefined when there's none within ten minutes of it. */
export function readingAt(readings: Reading[], t_s: number): Reading | undefined {
  let best: Reading | undefined;
  for (const reading of readings) {
    if (!best || Math.abs(reading[0] - t_s) < Math.abs(best[0] - t_s)) best = reading;
  }
  return best && Math.abs(best[0] - t_s) <= 600 ? best : undefined;
}
