import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { writeTable } from "./activities";
import { tryChange } from "./changes";
import { checkDelete, deletedRuns, putBackRun, tryAddWorkout, tryDeleteRun } from "./editdays";
import { currentPlan, tryMove } from "./moves";
import { runOn, type Plan } from "./plan";
import { savePlan } from "./plans";
import { ADD_TYPES, newRun, savedRunDays, type AddType } from "./rundays";
import { without } from "./stepedit";
import { TABLES } from "./scope";

const USER = "user-a";
const TODAY = "2026-11-02"; // Monday
const [TUE, WED, THU, SAT, SUN, NEXT_SAT] = ["2026-11-03", "2026-11-04", "2026-11-05", "2026-11-07", "2026-11-08", "2026-11-14"];

const dir = mkdtempSync(path.join(tmpdir(), "cadent-editdays-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const PLAN: Plan = {
  name: "Test",
  race: { date: "2026-11-15", distance_m: 21097, goal_time_s: 6600 },
  zones: { z2: [130, 150] },
  weeks: [
    {
      index: 1,
      start: TODAY,
      cutback: false,
      sessions: [
        { date: TUE, kind: "run", type: "easy", distance_m: 8000, duration_s: 3200, zone: "z2" },
        { date: SAT, kind: "run", type: "long", distance_m: 14000 },
      ],
    },
    {
      index: 2,
      start: "2026-11-09",
      cutback: false,
      sessions: [
        { date: NEXT_SAT, kind: "run", type: "long", distance_m: 15000 },
        { date: "2026-11-15", kind: "run", type: "race", distance_m: 21097 },
      ],
    },
  ],
};

let n = 0;
/** A fresh database with the plan, and a run recorded on each of `ran`. */
function setUp(...ran: string[]): string {
  const file = path.join(dir, `${n++}.db`);
  savePlan(USER, PLAN, file);
  writeTable(
    TABLES.activities,
    (db) => ["2026-10-25", ...ran].forEach((d) => db.prepare("INSERT INTO activities VALUES (?, ?, ?, 'running', 14000, 5000, NULL)").run(USER, d, d)),
    file,
  );
  return file;
}
const on = (file: string, day: string, today = TODAY) => runOn(currentPlan(USER, today, file)!, day);

/** Adds a run like the plan's own of that type, as the editor's Easy and Long start from. */
function add(date: string, type: string, distance_m: number, today: string, file: string) {
  const known = (ADD_TYPES as readonly string[]).includes(type);
  return tryAddWorkout(USER, date, known ? without(newRun(PLAN, type as AddType, date, distance_m), "date", "kind", "added") : { type, distance_m }, today, file);
}

describe("tryAddWorkout", () => {
  it("adds a run like the plan's own of that type, which can then be changed, moved and deleted", () => {
    const file = setUp();
    expect(add(WED, "easy", 6000, TODAY, file)).toEqual({ warnings: [] });
    expect(on(file, WED)).toEqual({ date: WED, kind: "run", type: "easy", distance_m: 6000, duration_s: 2400, zone: "z2", added: true });
    expect(tryChange(USER, WED, 7000, TODAY, WED, file)).toEqual({ warnings: [] });
    expect(tryMove(USER, WED, THU, file)).toEqual({ warnings: [] });
    expect(on(file, THU)).toMatchObject({ distance_m: 7000, added: true });
    expect(tryDeleteRun(USER, THU, TODAY, file)).toEqual({ warnings: [] });
    expect(on(file, THU)).toBeUndefined();
    expect(savedRunDays(USER, file)).toEqual({});
    // Nothing of the old run is left for the next one there.
    add(WED, "easy", 5000, TODAY, file);
    expect(on(file, WED)).toMatchObject({ distance_m: 5000 });
  });

  it("adds to a day whose own run was moved away, leaving that run alone", () => {
    const file = setUp();
    tryMove(USER, TUE, THU, file);
    add(TUE, "recovery", 5000, TODAY, file);
    expect(on(file, TUE)).toMatchObject({ type: "recovery", added: true });
    expect(on(file, THU)).toMatchObject({ type: "easy", distance_m: 8000, planned_date: TUE });
  });

  it("adds to a day whose run Cadent lined up with one recorded earlier", () => {
    const file = setUp(TODAY);
    expect(on(file, TUE)).toBeUndefined();
    expect(add(TUE, "easy", 5000, TODAY, file)).not.toHaveProperty("error");
    expect(on(file, TUE)).toMatchObject({ distance_m: 5000, added: true });
    expect(on(file, TODAY)).toMatchObject({ distance_m: 8000 });
  });

  it("refuses a long run over the 110% limit, even on a day a long run moved off", () => {
    const file = setUp();
    expect(add(SUN, "long", 16000, TODAY, file)).toHaveProperty("error");
    tryMove(USER, SAT, THU, file);
    expect(add(SAT, "long", 16000, TODAY, file)).toHaveProperty("error");
    expect(savedRunDays(USER, file)).toEqual({});
  });

  it("notes a run under the minimum", () => {
    expect(add(WED, "easy", 3000, TODAY, setUp())).toEqual({ warnings: [expect.stringContaining("under the 5 km minimum")] });
  });

  it("refuses a day that's taken, run, past or outside the plan, and fields it doesn't know", () => {
    const file = setUp(TUE, WED);
    for (const [date, type, metres, today] of [
      [SAT, "easy", 5000, TODAY],
      [WED, "easy", 5000, TODAY],
      [THU, "easy", 5000, SAT],
      ["2027-06-01", "easy", 5000, TODAY],
      ["nope", "easy", 5000, TODAY],
      [THU, "race", 5000, TODAY],
      [THU, "easy", 5000.5, TODAY],
      [THU, "easy", 100, TODAY],
    ] as const) {
      expect(add(date, type, metres, today, file), `${date} ${type} ${metres}`).toHaveProperty("error");
    }
  });
});

describe("an added run in a plan by distance", () => {
  it("goes by distance too, at the plan's pace", () => {
    const file = setUp();
    expect(add(SUN, "long", 10000, TODAY, file)).not.toHaveProperty("error");
    expect(on(file, SUN)).not.toHaveProperty("duration_s");
  });
});

describe("putBackRun", () => {
  it("says when the run is over the limit now", () => {
    const file = path.join(dir, "putback.db");
    savePlan(USER, PLAN, file);
    tryDeleteRun(USER, NEXT_SAT, TODAY, file);
    tryDeleteRun(USER, SAT, TODAY, file);
    expect(putBackRun(USER, NEXT_SAT, TODAY, file)).toEqual({ warnings: [expect.stringMatching(/^Long run of 15.0 km is over/)] });
  });
});

describe("tryDeleteRun", () => {
  it("deletes a plan run, moved or not, and puts it back on its own day", () => {
    const file = setUp();
    tryMove(USER, TUE, THU, file);
    expect(tryDeleteRun(USER, THU, TODAY, file)).toEqual({ warnings: [] });
    expect([on(file, TUE), on(file, THU)]).toEqual([undefined, undefined]);
    expect([...deletedRuns(USER, TODAY, file).keys()]).toEqual([TUE]);
    expect(putBackRun(USER, TUE, TODAY, file)).toEqual({ warnings: [] });
    expect(on(file, TUE)).toEqual(PLAN.weeks[0].sessions[0]);
    expect(putBackRun(USER, TUE, TODAY, file)).toHaveProperty("error");
  });

  it("says when a later long run would then be over the limit", () => {
    const file = path.join(dir, "limit.db");
    savePlan(USER, PLAN, file);
    expect(checkDelete(USER, SAT, TODAY, file)).toEqual({ warnings: [expect.stringMatching(/^Sat, Nov 14: Long run of 15.0 km is over/)] });
  });

  it("keeps the race, and a run already done", () => {
    const file = setUp(TUE);
    expect(tryDeleteRun(USER, "2026-11-15", TODAY, file)).toHaveProperty("error");
    expect(tryDeleteRun(USER, TUE, WED, file)).toHaveProperty("error");
    expect(tryDeleteRun(USER, WED, TODAY, file)).toHaveProperty("error");
  });

  it("is cleared by importing a plan", () => {
    const file = setUp();
    tryDeleteRun(USER, TUE, TODAY, file);
    add(WED, "easy", 5000, TODAY, file);
    savePlan(USER, PLAN, file);
    expect(savedRunDays(USER, file)).toEqual({});
  });
});
