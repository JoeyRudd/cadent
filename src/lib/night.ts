// One night from falling asleep to waking, as the sync stores it. Pure: the chart uses it in the browser.

import { hoursMinutes } from "./format";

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

/** Each reading as the average of those within `window_s` around it, so the night's shape shows through the jitter. */
export function smooth(readings: Reading[], window_s: number): Reading[] {
  return readings.map(([t]) => {
    const near = readings.filter(([u]) => Math.abs(u - t) <= window_s / 2);
    return [t, near.reduce((sum, [, v]) => sum + v, 0) / near.length];
  });
}

/** The overnight measures the Last night page shows, one at a time. */
export type Measure = "hrv" | "sleep" | "rhr";

/** Sleep against the usual: "1:55 short", "0:40 more". Half an hour either way is an ordinary night. */
export function sleepNote(sleep_s: number | null, usual_s: number | null): { label: string; good: boolean } | undefined {
  if (sleep_s === null || usual_s === null || Math.abs(sleep_s - usual_s) < 1800) return undefined;
  return { label: `${hoursMinutes(Math.abs(sleep_s - usual_s))} ${sleep_s < usual_s ? "short" : "more"}`, good: sleep_s > usual_s };
}

/** Resting heart rate over the usual. A few beats up is noise; five or more is worth noticing. */
export function rhrNote(rhr: number | null, usual_rhr: number | null): { label: string; good: boolean } | undefined {
  return rhr !== null && usual_rhr !== null && rhr - usual_rhr >= 5 ? { label: `+${rhr - usual_rhr} bpm`, good: false } : undefined;
}
