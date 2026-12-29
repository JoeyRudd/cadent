import { describe, expect, it } from "vitest";

import {
  ago,
  blockLabel,
  dist,
  paceIn,
  runLabel,
  runTime,
  target,
  clock,
  dayLabel,
  dayOfMonth,
  duration,
  extraLabel,
  hoursMinutes,
  km,
  pace,
  paceTarget,
  shortDate,
  timeAndPace,
  shortDayLabel,
  weekProgress,
  weekTotals,
  weekday,
  weeksAway,
  zoneLabel,
} from "./format";

describe("units", () => {
  it("formats distance, pace and duration", () => {
    expect(km(5000)).toBe("5.0");
    expect(km(21097)).toBe("21.1");
    expect(pace(340)).toBe("5:40");
    expect(pace(305)).toBe("5:05");
    expect(duration(20)).toBe("20 s");
    expect(duration(300)).toBe("5 min");
    expect(duration(90)).toBe("1 min 30 s");
    expect(hoursMinutes(26400)).toBe("7:20");
    expect(hoursMinutes(25530)).toBe("7:06");
    expect(clock(2480)).toBe("41:20");
    expect(clock(3725)).toBe("1:02:05");
    expect(zoneLabel("z2")).toBe("Zone 2");
  });

  it("formats plan dates without shifting the day", () => {
    expect(dayLabel("2026-10-27")).toBe("Tuesday, Oct 27");
    expect(shortDayLabel("2026-10-27")).toBe("Tue, Oct 27");
    expect(weekday("2026-10-28")).toBe("Wed");
  });
});

describe("blockLabel", () => {
  it("formats reps of a duration with pace and rest", () => {
    expect(
      blockLabel({
        label: "sub-threshold",
        reps: 4,
        duration_s: 360,
        pace_s_per_km: [340, 355],
        recovery_s: 60,
      }),
    ).toEqual({ name: "Sub-threshold", detail: "4 × 6 min @ 5:40–5:55 /km, 1 min rest" });
  });

  it("formats a distance, a heart-rate ceiling, bare reps and an empty block", () => {
    expect(blockLabel({ label: "warm-up", distance_m: 2000 }).detail).toBe("2.0 km");
    expect(blockLabel({ label: "HM pace", distance_m: 3000, hr_ceiling: 184 }).detail).toBe(
      "3.0 km under 184 bpm",
    );
    expect(blockLabel({ label: "strides", reps: 2 }).detail).toBe("× 2");
    expect(blockLabel({ label: "cool-down" })).toEqual({ name: "Cool-down", detail: "" });
  });
});

describe("run pills", () => {
  it("formats a single pace target as approximate and a range as is", () => {
    expect(paceTarget(405)).toBe("~6:45 /km");
    expect(paceTarget([390, 420])).toBe("6:30–7:00 /km");
  });

  it("formats extras with a rep range, single reps or no reps", () => {
    expect(extraLabel({ type: "strides", reps: [4, 6], duration_s: 20 })).toBe("Strides 4–6 × 20 s");
    expect(extraLabel({ type: "strides", reps: 4, duration_s: 20 })).toBe("Strides 4 × 20 s");
    expect(extraLabel({ type: "strides", duration_s: 20 })).toBe("20 s strides");
  });
});

describe("timeAndPace", () => {
  it("joins time and pace, or just the time without a pace", () => {
    expect(timeAndPace(2472, 348)).toBe("41:12 · 5:48 /km");
    expect(timeAndPace(2472, null)).toBe("41:12");
  });
});

describe("week helpers", () => {
  it("formats short dates", () => {
    expect(shortDate("2026-10-26")).toBe("Oct 26");
    expect(dayOfMonth("2026-11-02")).toBe("2");
    expect(dayOfMonth("2026-10-28")).toBe("28");
  });

  it("says where a week stands, by distance", () => {
    const week = { start: "2026-10-26", end: "2026-11-01", planned_m: 38000, actual_m: 23400, planned_s: 0, duration_s: 0 };
    const byKm = { units: "km", measure: "distance" } as const;
    expect(weekProgress(week, "2026-10-29", byKm)).toBe("14.6 km to go");
    expect(weekProgress({ ...week, actual_m: 38000 }, "2026-10-29", byKm)).toBe("Week's distance done");
    expect(weekProgress(week, "2026-11-03", byKm)).toBe("14.6 km under plan, that's fine");
    expect(weekProgress({ ...week, actual_m: 0 }, "2026-10-20", byKm)).toBe("Starts Mon, Oct 26");
    expect(weekProgress(week, "2026-10-29", { units: "mi", measure: "distance" })).toBe("9.1 mi to go");
  });

  it("says where a week stands, by time", () => {
    const week = { start: "2026-10-26", end: "2026-11-01", planned_m: 0, actual_m: 0, planned_s: 18600, duration_s: 13800 };
    expect(weekProgress(week, "2026-10-29")).toBe("1:20 to go");
    expect(weekProgress({ ...week, duration_s: 18600 }, "2026-10-29")).toBe("Week's time done");
  });

  it("totals a week by time or by distance, with how far along it is", () => {
    const week = { planned_m: 40000, actual_m: 10000, planned_s: 18600, duration_s: 9300 };
    expect(weekTotals(week)).toEqual({ done: "2:35", planned: "5:10", unit: "h", percent: 50 });
    expect(weekTotals(week, { units: "mi", measure: "distance" })).toEqual({ done: "6.2", planned: "24.9", unit: "mi", percent: 25 });
    expect(weekTotals({ ...week, planned_s: 0 }).percent).toBe(0);
    expect(weekTotals({ ...week, duration_s: 30000 }).percent).toBe(100);
  });

  it("says how far a week is from this one", () => {
    const now = "2026-10-26";
    expect(weeksAway("2026-10-26", now)).toBe("This week");
    expect(weeksAway("2026-10-19", now)).toBe("Last week");
    expect(weeksAway("2026-10-05", now)).toBe("3 weeks ago");
    expect(weeksAway("2026-11-02", now)).toBe("Next week");
    expect(weeksAway("2026-11-16", now)).toBe("In 3 weeks");
  });
});

describe("ago", () => {
  const now = new Date("2026-12-07T15:00:00Z");
  it("says how long ago, in the largest unit that reads naturally", () => {
    expect(ago("2026-12-07T14:59:40+00:00", now)).toBe("just now");
    expect(ago("2026-12-07T14:46:00+00:00", now)).toBe("14 min ago");
    expect(ago("2026-12-07T12:00:00+00:00", now)).toBe("3 h ago");
    expect(ago("2026-12-04T15:00:00+00:00", now)).toBe("3 days ago");
  });
});

describe("units and time", () => {
  it("shows distance and pace in km or miles", () => {
    expect(dist(10000)).toBe("10.0");
    expect(dist(10000, "mi")).toBe("6.2");
    expect(paceIn(340)).toBe("5:40");
    expect(paceIn(340, "mi")).toBe("9:07");
  });

  it("writes run times the way the plan does", () => {
    expect(runTime(3900)).toBe("65 min");
    expect(runTime(6900)).toBe("1:55 h");
  });

  it("leads with time for a run that goes by time, unless distance is chosen", () => {
    const run = { date: "2026-12-08", kind: "run", type: "easy", distance_m: 10000, duration_s: 3900 } as const;
    expect(target(run)).toEqual({ value: "65", unit: "min", backup: "about 10.0 km" });
    expect(target(run, { units: "mi", measure: "distance" })).toEqual({ value: "6.2", unit: "mi", backup: "65 min" });
    const trial = { date: "2026-12-30", kind: "run", type: "race", distance_m: 8000 } as const;
    expect(target(trial)).toEqual({ value: "8.0", unit: "km", backup: undefined });
  });
});

describe("workouts from the editor", () => {
  const repeat = { label: "repeat", reps: 4, steps: [{ label: "hard", duration_s: 180 }, { label: "float", distance_m: 400 }] };
  it("names a repeat by its first step and spells out the rest", () => {
    expect(blockLabel(repeat)).toEqual({ name: "Hard", detail: "4 × (hard 3 min, float 0.4 km)" });
    expect(blockLabel({ ...repeat, label: "hills", recovery_m: 1000 })).toEqual({ name: "Hills", detail: "4 × (hard 3 min, float 0.4 km), 1.0 km recovery" });
    expect(blockLabel({ label: "warm-up", duration_s: 600, lap_button: true }).detail).toBe("10 min, until you press lap");
  });
  it("goes by the run's type when its steps have no name of their own", () => {
    expect(runLabel({ type: "intervals", blocks: [{ label: "warm-up" }, { label: "repeat", reps: 2, steps: [{ label: "run", duration_s: 60 }] }] })).toBe("Intervals");
    expect(runLabel({ type: "easy", blocks: [{ label: "run", duration_s: 2400 }] })).toBe("Easy run");
  });
});
