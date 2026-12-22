import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";

import { activitiesBetween, type Activity } from "./activities";
import { TABLES } from "./scope";
import type { Plan } from "./plan";
import { addDays, chartWeeks, dayParam, dayStatus, gridFromZero, mondayOf, neighbourWeeks, planTotals, weekBounds, weekOf } from "./week";

// One week, so editing data/plan.json never breaks these tests.
const plan: Plan = {
  name: "Test plan",
  race: { date: "2026-11-08", distance_m: 21097, goal_time_s: 6600 },
  zones: {},
  weeks: [
    {
      index: 1,
      start: "2026-10-26",
      cutback: false,
      sessions: [
        { date: "2026-10-26", kind: "lift", name: "Full-body A" },
        { date: "2026-10-27", kind: "run", type: "easy", distance_m: 5000 },
        { date: "2026-10-28", kind: "run", type: "tempo", distance_m: 8000 },
        { date: "2026-10-30", kind: "run", type: "easy", distance_m: 6000 },
        { date: "2026-11-01", kind: "run", type: "long", distance_m: 14000 },
      ],
    },
  ],
};

function activity(date: string, distance_m: number, type = "running"): Activity {
  return { id: `${date}-${distance_m}`, date, type, distance_m, duration_s: 1800, avg_hr: null };
}

describe("dayStatus", () => {
  it("is on plan within ±10%", () => {
    expect(dayStatus(10000, 9000, "2026-10-27", "2026-10-28")).toBe("done");
    expect(dayStatus(10000, 11000, "2026-10-27", "2026-10-28")).toBe("done");
  });

  it("is short or over beyond 10%", () => {
    expect(dayStatus(10000, 8999, "2026-10-27", "2026-10-28")).toBe("short");
    expect(dayStatus(10000, 11001, "2026-10-27", "2026-10-28")).toBe("over");
  });

  it("isn't short yet while today is still going", () => {
    expect(dayStatus(10000, 3000, "2026-10-28", "2026-10-28")).toBe("upcoming");
  });

  it("is missed only once the day has passed", () => {
    expect(dayStatus(5000, 0, "2026-10-27", "2026-10-28")).toBe("missed");
    expect(dayStatus(5000, 0, "2026-10-28", "2026-10-28")).toBe("upcoming");
    expect(dayStatus(5000, 0, "2026-10-29", "2026-10-28")).toBe("upcoming");
  });

  it("is rest or extra run with nothing planned", () => {
    expect(dayStatus(0, 0, "2026-10-27", "2026-10-28")).toBe("rest");
    expect(dayStatus(0, 3000, "2026-10-27", "2026-10-28")).toBe("extra");
  });
});

describe("weekBounds", () => {
  it("runs Monday to Sunday", () => {
    const week = { start: "2026-10-26", end: "2026-11-01" };
    expect(weekBounds(plan, "2026-10-26")).toEqual(week);
    expect(weekBounds(plan, "2026-11-01")).toEqual(week);
  });

  it("is undefined outside the plan", () => {
    expect(weekBounds(plan, "2026-10-25")).toBeUndefined();
    expect(weekBounds(plan, "2026-11-02")).toBeUndefined();
  });
});

describe("weekOf", () => {
  const activities = [
    activity("2026-10-25", 9000), // the Sunday before: not this week
    activity("2026-10-26", 3000), // extra run on a lift day
    activity("2026-10-27", 3000),
    activity("2026-10-27", 2500), // two runs add up: 5.5 km of 5 km
    activity("2026-10-28", 5000, "cycling"), // not a run
  ];
  const week = weekOf(plan, activities, "2026-10-29")!;

  it("lists seven days from Monday with a status each", () => {
    expect(week.days.map((d) => [d.date, d.status])).toEqual([
      ["2026-10-26", "extra"],
      ["2026-10-27", "done"],
      ["2026-10-28", "missed"],
      ["2026-10-29", "rest"],
      ["2026-10-30", "upcoming"],
      ["2026-10-31", "rest"],
      ["2026-11-01", "upcoming"],
    ]);
  });

  it("lists each day's lifts next to its runs", () => {
    expect(week.days[0].lifts).toEqual([{ date: "2026-10-26", kind: "lift", name: "Full-body A" }]);
    expect(week.days[1].lifts).toEqual([]);
  });

  it("shows another week with statuses against today", () => {
    const past = weekOf(plan, activities, "2026-11-20", "2026-10-28")!;
    expect(past.start).toBe("2026-10-26");
    expect(past.days.map((d) => d.status)).toEqual(["extra", "done", "missed", "rest", "missed", "rest", "missed"]);
  });

  it("totals planned and actual distance", () => {
    expect(week.planned_m).toBe(33000);
    expect(week.actual_m).toBe(8500);
  });

  it("totals time and counts runs", () => {
    expect(week.days[1].recorded).toBe(2);
    expect(week.days[1].duration_s).toBe(3600);
    expect(week.days[2].recorded).toBe(0);
    expect(week.duration_s).toBe(5400);
    expect(week.runs_planned).toBe(4);
    // Tuesday's planned run was done; Monday's extra run isn't one of the four.
    expect(week.runs_done).toBe(1);
  });

  it("is undefined outside the plan", () => {
    expect(weekOf(plan, activities, "2026-11-02")).toBeUndefined();
  });
});

describe("mondayOf", () => {
  it("is the Monday of the day's calendar week", () => {
    expect(mondayOf("2026-10-26")).toBe("2026-10-26");
    expect(mondayOf("2026-10-29")).toBe("2026-10-26");
    expect(mondayOf("2026-11-01")).toBe("2026-10-26");
    expect(mondayOf("2026-01-01")).toBe("2025-12-29");
  });
});

describe("dayParam", () => {
  it("takes a real day", () => {
    expect(dayParam("2026-10-28")).toBe("2026-10-28");
  });

  it("ignores a missing, repeated or made-up day", () => {
    expect(dayParam(undefined)).toBeUndefined();
    expect(dayParam(["2026-10-26", "2026-11-02"])).toBeUndefined();
    expect(dayParam("2026-02-30")).toBeUndefined();
    expect(dayParam("next")).toBeUndefined();
  });
});

describe("neighbourWeeks", () => {
  const three: Plan = {
    ...plan,
    weeks: [
      { index: 1, start: "2026-10-26", cutback: false, sessions: [] },
      { index: 2, start: "2026-11-02", cutback: false, sessions: [] },
      { index: 3, start: "2026-11-09", cutback: false, sessions: [] },
    ],
  };

  it("is the weeks either side", () => {
    expect(neighbourWeeks(three, "2026-11-02")).toEqual({ prev: "2026-10-26", next: "2026-11-09" });
  });

  it("stops at the ends of the plan", () => {
    expect(neighbourWeeks(three, "2026-10-26")).toEqual({ prev: undefined, next: "2026-11-02" });
    expect(neighbourWeeks(three, "2026-11-09")).toEqual({ prev: "2026-11-02", next: undefined });
  });

  it("leads back into the plan from a week outside it", () => {
    expect(neighbourWeeks(three, "2026-10-05")).toEqual({ prev: undefined, next: "2026-10-26" });
    expect(neighbourWeeks(three, "2027-01-04")).toEqual({ prev: "2026-11-09", next: undefined });
  });
});

describe("planTotals", () => {
  it("sums each week's planned runs, not its lifts", () => {
    expect(planTotals(plan, [])).toEqual([{ index: 1, start: "2026-10-26", cutback: false, planned_m: 33000, actual_m: 0 }]);
  });

  it("sums the runs recorded inside each week", () => {
    const activities = [
      activity("2026-10-25", 9000), // the Sunday before
      activity("2026-10-27", 5000),
      activity("2026-11-01", 14000),
      activity("2026-10-28", 5000, "cycling"),
    ];
    expect(planTotals(plan, activities)[0].actual_m).toBe(19000);
  });
});

describe("chartWeeks", () => {
  const long: Plan = {
    ...plan,
    weeks: Array.from({ length: 20 }, (_, i) => {
      const start = addDays("2026-10-26", i * 7);
      return { index: i + 1, start, cutback: false, sessions: [{ date: start, kind: "run" as const, type: "easy" as const, distance_m: 10_000 + i }] };
    }),
  };
  const monday = (i: number) => addDays("2026-10-26", i * 7);

  it("shows what was run in weeks gone by and the plan from this week on", () => {
    const ran = [{ id: "1", date: monday(9), type: "running", distance_m: 7000, duration_s: 2700, avg_hr: null }];
    const weeks = chartWeeks(long, ran, monday(10), monday(10));
    expect(weeks).toHaveLength(12);
    expect(weeks[0].start).toBe(monday(1));
    expect(weeks[8]).toEqual({ start: monday(9), distance_m: 7000, planned: false });
    expect(weeks[9]).toEqual({ start: monday(10), distance_m: 10_010, planned: true });
  });

  it("stays inside the plan at both ends, and takes a plan shorter than the chart", () => {
    expect(chartWeeks(long, [], monday(0), monday(0))[0].start).toBe(monday(0));
    expect(chartWeeks(long, [], monday(19), monday(0)).map((w) => w.start)).toEqual(Array.from({ length: 12 }, (_, i) => monday(8 + i)));
    expect(chartWeeks(plan, [], "2026-10-26", "2026-10-26")).toHaveLength(1);
  });
});

describe("gridFromZero", () => {
  it("starts at zero and ends just over the biggest week", () => {
    expect(gridFromZero(18)).toEqual([0, 10, 20]);
    expect(gridFromZero(48)).toEqual([0, 20, 40, 60]);
    expect(gridFromZero(92)).toEqual([0, 50, 100]);
  });

  it("still has a scale with nothing run, or more than anyone runs", () => {
    expect(gridFromZero(0)).toEqual([0, 5, 10]);
    expect(gridFromZero(1000)).toEqual([0, 100, 200, 300, 400]);
  });
});

describe("activitiesBetween", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cadent-"));
  afterAll(() => rmSync(dir, { recursive: true }));

  it("is empty when the database doesn't exist", () => {
    expect(activitiesBetween("user-a", "2026-10-26", "2026-11-01", path.join(dir, "missing.db"))).toEqual([]);
  });

  it("is empty when the table doesn't exist", () => {
    const file = path.join(dir, "empty.db");
    new DatabaseSync(file).close();
    expect(activitiesBetween("user-a", "2026-10-26", "2026-11-01", file)).toEqual([]);
  });

  it("reads activities in the date range", () => {
    const file = path.join(dir, "cadent.db");
    const db = new DatabaseSync(file);
    db.exec(TABLES.activities);
    const insert = db.prepare("INSERT INTO activities VALUES (?, ?, ?, ?, ?, ?, ?)");
    insert.run("user-a", "a", "2026-10-25", "running", 9000, 3000, 150);
    insert.run("user-a", "b", "2026-10-27", "running", 5000, 1800, 148);
    insert.run("user-a", "c", "2026-11-01", "trail_running", 14000, 5400, null);
    insert.run("user-b", "d", "2026-10-28", "running", 8000, 2800, 150);
    db.close();

    expect(activitiesBetween("user-a", "2026-10-26", "2026-11-01", file).map((a) => ({ ...a }))).toEqual([
      { id: "b", date: "2026-10-27", type: "running", distance_m: 5000, duration_s: 1800, avg_hr: 148 },
      { id: "c", date: "2026-11-01", type: "trail_running", distance_m: 14000, duration_s: 5400, avg_hr: null },
    ]);
  });
});

describe("lifts", () => {
  it("counts a planned lift done a day late on its planned day, and an unplanned one on its own day", () => {
    // The plan's Monday lift was done on Tuesday, and a second, unplanned one on Saturday.
    const done = [activity("2026-10-27", 0, "strength_training"), activity("2026-10-31", 0, "strength_training"), activity("2026-10-27", 5000)];
    const week = weekOf(plan, done, "2026-11-01")!;
    expect(week.days.map((d) => d.lifted)).toEqual([1, 0, 0, 0, 0, 1, 0]);
    expect(week).toMatchObject({ lifts_planned: 1, lifts_done: 1, actual_m: 5000 });
  });
});

describe("runs that go by time", () => {
  const timed: Plan = {
    ...plan,
    weeks: [{ ...plan.weeks[0], sessions: [{ date: "2026-10-27", kind: "run", type: "easy", distance_m: 10000, duration_s: 3900 }] }],
  };

  it("are judged on moving time, so a slow day covering less ground is still done", () => {
    const slow = { ...activity("2026-10-27", 8500), duration_s: 3850 };
    const day = weekOf(timed, [slow], "2026-10-28")!.days[1];
    expect(day).toMatchObject({ planned_m: 10000, planned_s: 3900, status: "done" });
    const cut = { ...activity("2026-10-27", 8500), duration_s: 3000 };
    expect(weekOf(timed, [cut], "2026-10-28")!.days[1].status).toBe("short");
  });

  it("estimate a distance run's time at its pace, or 6:30 /km", () => {
    expect(weekOf(plan, [], "2026-10-26")!.days[1].planned_s).toBe(1950);
  });
});
