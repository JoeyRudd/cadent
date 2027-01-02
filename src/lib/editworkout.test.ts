import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { writeTable } from "./activities";
import { savedChanges, tryChange } from "./changes";
import { deletedRuns, putBackRun, tryAddWorkout, tryDeleteRun } from "./editdays";
import { checkEditRun, editableRun, NOT_LONG, resetRun, tryEditRun, trySaveRun, undoEdit } from "./editworkout";
import { currentPlan, tryMove } from "./moves";
import { runOn, type Plan } from "./plan";
import { savePlan } from "./plans";
import { savedRunDays } from "./rundays";
import { TABLES } from "./scope";
import { addShoe, pickShoe, savedShoes, shoeFor } from "./shoes";
import { stepTotals } from "./steps";

const USER = "user-a";
const TODAY = "2026-11-02"; // Monday
const [TUE, WED, THU, SAT, NEXT_TUE, NEXT_SAT, RACE] = ["2026-11-03", "2026-11-04", "2026-11-05", "2026-11-07", "2026-11-10", "2026-11-14", "2026-11-15"];

const dir = mkdtempSync(path.join(tmpdir(), "cadent-editworkout-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const PLAN: Plan = {
  name: "Test",
  race: { date: RACE, distance_m: 21097, goal_time_s: 6600 },
  zones: { z2: [130, 150] },
  weeks: [
    {
      index: 1,
      start: TODAY,
      cutback: false,
      sessions: [
        { date: TUE, kind: "run", type: "tempo", distance_m: 8000, duration_s: 3200, blocks: [{ label: "warm-up", duration_s: 900 }, { label: "tempo", duration_s: 1200 }, { label: "cool-down" }] },
        { date: SAT, kind: "run", type: "long", distance_m: 14000 },
      ],
    },
    {
      index: 2,
      start: "2026-11-09",
      cutback: false,
      sessions: [
        { date: NEXT_TUE, kind: "run", type: "tempo", distance_m: 9000 },
        { date: NEXT_SAT, kind: "run", type: "long", distance_m: 15000 },
        { date: RACE, kind: "run", type: "race", distance_m: 21097 },
      ],
    },
  ],
};

let n = 0;
/** A fresh database with the plan, and a 14 km run recorded before it and on each of `ran`. */
function setUp(...ran: string[]): string {
  const file = path.join(dir, `${n++}.db`);
  savePlan(USER, PLAN, file);
  writeTable(
    TABLES.activities,
    (db) => ["2026-10-25", ...ran].forEach((d) => db.prepare("INSERT INTO activities VALUES (?, ?, ?, 'running', 14000, 5600, NULL)").run(USER, d, d)),
    file,
  );
  return file;
}
const on = (file: string, day: string, today = TODAY) => runOn(currentPlan(USER, today, file)!, day);

const intervals = {
  type: "intervals",
  blocks: [
    { label: "warm-up", distance_m: 2000 },
    { label: "repeat", reps: 4, steps: [{ label: "run", distance_m: 1000 }, { label: "recovery", distance_m: 400 }] },
    { label: "cool-down", distance_m: 1500 },
  ],
};

describe("tryEditRun", () => {
  it("saves the steps with the server's own total, whatever the browser says", () => {
    const file = setUp();
    const result = tryEditRun(USER, TUE, { ...intervals, distance_m: 1, duration_s: 1 }, "one", TODAY, file);
    expect(result).toEqual({ run: expect.objectContaining({ distance_m: 9100 }), days: [TUE], warnings: [] });
    expect(on(file, TUE)).toEqual({ date: TUE, kind: "run", ...intervals, distance_m: 9100, edited: true, planned_distance_m: 8000 });
    expect(on(file, NEXT_TUE)).toEqual(PLAN.weeks[1].sessions[0]);
  });

  it("changes an easy length with no steps too", () => {
    const file = setUp();
    expect(tryEditRun(USER, TUE, { type: "easy", distance_m: 6000, duration_s: 2400, zone: "z2" }, "one", TODAY, file)).not.toHaveProperty("error");
    expect(on(file, TUE)).toMatchObject({ type: "easy", distance_m: 6000, duration_s: 2400 });
  });

  it("keeps the run's move and picked shoes, and drops its changed distance", () => {
    const file = setUp();
    const shoe = addShoe(USER, { brand: "Nike", model: "Fly", start_m: 0 }, [], TODAY, file);
    tryChange(USER, TUE, 7000, TODAY, TUE, file);
    tryMove(USER, TUE, THU, file);
    pickShoe(USER, THU, shoe, TODAY, file);
    expect(tryEditRun(USER, THU, intervals, "one", TODAY, file)).not.toHaveProperty("error");
    expect(on(file, TUE)).toBeUndefined();
    expect(on(file, THU)).toMatchObject({ distance_m: 9100, planned_date: TUE, planned_distance_m: 8000 });
    expect(savedChanges(USER, file)).toEqual({});
    expect(shoeFor(savedShoes(USER, file), currentPlan(USER, TODAY, file), THU)).toMatchObject({ shoe: { id: shoe }, picked: true });
  });

  it("can then change in length, move, be edited again and be deleted", () => {
    const file = setUp();
    tryEditRun(USER, TUE, intervals, "one", TODAY, file);
    expect(tryChange(USER, TUE, 10000, TODAY, TUE, file)).toEqual({ warnings: [] });
    expect(on(file, TUE)).toMatchObject({ distance_m: 10000, planned_distance_m: 8000 });
    tryEditRun(USER, TUE, { type: "tempo", distance_m: 8500 }, "one", TODAY, file);
    expect(on(file, TUE)).toMatchObject({ distance_m: 8500, type: "tempo" });
    tryDeleteRun(USER, TUE, TODAY, file);
    expect([...deletedRuns(USER, TODAY, file).values()]).toEqual([PLAN.weeks[0].sessions[0]]);
    putBackRun(USER, TUE, TODAY, file);
    expect(on(file, TUE)).toEqual(PLAN.weeks[0].sessions[0]);
  });

  it("refuses a long run over the limit, however it's written, and saves nothing", () => {
    const file = setUp();
    const long = { type: "long", distance_m: 14000, blocks: [{ label: "run", distance_m: 16000 }] };
    expect(tryEditRun(USER, SAT, long, "one", TODAY, file)).toEqual({ error: expect.stringContaining("over the 15.4 km limit") });
    expect(savedRunDays(USER, file)).toEqual({});
  });

  it("refuses what it can't read", () => {
    const file = setUp();
    for (const bad of [null, {}, { type: "easy" }, { type: "easy", distance_m: 100 }, { type: "easy", distance_m: 5000.5 }, { type: "easy", blocks: [{ label: "run" }] }, { type: "easy", blocks: [{ label: "run", duration_s: 60, pace_s_per_km: [1e-9, 1e-9] }] }]) {
      expect(tryEditRun(USER, TUE, bad, "one", TODAY, file), JSON.stringify(bad)).toHaveProperty("error");
    }
    expect(tryEditRun(USER, WED, intervals, "one", TODAY, file)).toHaveProperty("error");
    expect(tryEditRun(USER, "nope", intervals, "one", TODAY, file)).toHaveProperty("error");
    expect(tryEditRun(USER, TUE, intervals, "all" as "one", TODAY, file)).toHaveProperty("error");
    expect(tryEditRun(USER, RACE, intervals, "one", TODAY, file)).toEqual({ error: "The race stays a race." });
    expect(tryEditRun("user-b", TUE, intervals, "one", TODAY, file)).toHaveProperty("error");
    expect(savedRunDays(USER, file)).toEqual({});
  });

  it("holds a finished run to today's limits: no longer than was run or planned, and the same type", () => {
    const file = setUp(TUE);
    const long = (distance_m: number) => tryEditRun(USER, TUE, { type: "tempo", blocks: [{ label: "run", distance_m }] }, "one", WED, file);
    expect(long(20000)).toEqual({ error: expect.stringContaining("already run") });
    expect(tryEditRun(USER, TUE, intervals, "one", WED, file)).toEqual({ error: expect.stringContaining("type stays") });
    expect(long(13000)).not.toHaveProperty("error");
    expect(tryEditRun(USER, TUE, intervals, "one", "2026-11-09", setUp())).toEqual({ error: "That run is in the past." });
  });

  it("keeps an added run added", () => {
    const file = setUp();
    tryAddWorkout(USER, WED, { type: "easy", distance_m: 5000 }, TODAY, file);
    tryEditRun(USER, WED, { type: "easy", distance_m: 6000 }, "one", TODAY, file);
    expect(on(file, WED)).toEqual({ date: WED, kind: "run", type: "easy", distance_m: 6000, added: true });
    expect(resetRun(USER, WED, TODAY, file)).toHaveProperty("error");
    tryDeleteRun(USER, WED, TODAY, file);
    expect(savedRunDays(USER, file)).toEqual({});
  });
});

describe("this and later runs", () => {
  it("changes every later run of the type still to do, and previews without saving", () => {
    const file = setUp();
    const preview = checkEditRun(USER, TUE, intervals, "later", TODAY, file);
    expect(preview).toMatchObject({ days: [TUE, NEXT_TUE] });
    expect(savedRunDays(USER, file)).toEqual({});
    expect(tryEditRun(USER, TUE, intervals, "later", TODAY, file)).toEqual(preview);
    expect([on(file, TUE), on(file, NEXT_TUE)]).toMatchObject([{ type: "intervals", distance_m: 9100 }, { type: "intervals", distance_m: 9100 }]);
    expect(on(file, SAT)).toEqual(PLAN.weeks[0].sessions[1]);
  });

  it("saves none of them when one would break a rule", () => {
    const file = setUp();
    expect(tryEditRun(USER, SAT, { type: "long", distance_m: 17000 }, "later", TODAY, file)).toHaveProperty("error");
    expect(savedRunDays(USER, file)).toEqual({});
  });

  it("can shorten them together, where shortening the first alone would leave the next too long", () => {
    const file = path.join(dir, "together.db");
    savePlan(USER, PLAN, file);
    expect(tryEditRun(USER, SAT, { type: "long", distance_m: 10000 }, "one", TODAY, file)).toEqual({ error: expect.stringContaining("Sat, Nov 14") });
    expect(tryEditRun(USER, SAT, { type: "long", distance_m: 10000 }, "later", TODAY, file)).toMatchObject({ days: [SAT, NEXT_SAT] });
  });

  it("lets a finished run be as long as was run, and go back to the plan", () => {
    const file = setUp(SAT);
    writeTable("", (db) => db.prepare("UPDATE activities SET distance_m = 30000 WHERE date = ?").run(SAT), file);
    writeTable(TABLES.syncs, (db) => db.prepare("INSERT INTO syncs VALUES (?, ?)").run(USER, "2026-11-05T00:00:00Z"), file);
    // Synced only to Thursday, so Saturday still counts as planned: 14 km.
    expect(tryEditRun(USER, SAT, { type: "long", distance_m: 25000 }, "one", "2026-11-08", file)).not.toHaveProperty("error");
    expect(resetRun(USER, SAT, "2026-11-08", file)).not.toHaveProperty("error");
    expect(on(file, SAT, "2026-11-08")).toEqual(PLAN.weeks[0].sessions[1]);
  });
});

describe("resetRun", () => {
  it("puts back the plan's workout, keeping the day it was moved to", () => {
    const file = setUp();
    tryEditRun(USER, TUE, intervals, "one", TODAY, file);
    tryChange(USER, TUE, 9500, TODAY, TUE, file);
    tryMove(USER, TUE, THU, file);
    expect(resetRun(USER, THU, TODAY, file)).toEqual({ warnings: [] });
    expect(on(file, THU)).toEqual({ ...PLAN.weeks[0].sessions[0], date: THU, planned_date: TUE });
    expect(savedRunDays(USER, file)).toEqual({});
  });

  it("is not what putting the length back does: the steps stay", () => {
    const file = setUp();
    tryEditRun(USER, TUE, intervals, "one", TODAY, file);
    tryChange(USER, TUE, 8500, TODAY, TUE, file);
    tryChange(USER, TUE, undefined, TODAY, TUE, file);
    expect(on(file, TUE)).toEqual({ date: TUE, kind: "run", ...intervals, distance_m: 8000, edited: true });
    tryEditRun(USER, TUE, { type: "tempo", distance_m: 8000 }, "one", TODAY, file);
    tryChange(USER, TUE, undefined, TODAY, TUE, file);
    expect(savedChanges(USER, file)).toEqual({});
  });
});

describe("editableRun", () => {
  it("gives every step a length, with the paces and later runs the editor shows", () => {
    const file = setUp();
    const open = editableRun(USER, TUE, TODAY, file)!;
    expect(open.blocks[2]).toEqual({ label: "cool-down", duration_s: 1080 });
    expect(open.paces).toEqual({ easy: 400, goal: 313 });
    expect(open.later).toEqual([NEXT_TUE]);
    const saved = tryEditRun(USER, TUE, { type: "tempo", blocks: open.blocks }, "one", TODAY, file);
    expect(saved).toMatchObject({ run: { distance_m: stepTotals(open.blocks, open.paces).distance_m } });
    expect(editableRun(USER, WED, TODAY, file)).toBeUndefined();
  });
});

describe("tryAddWorkout", () => {
  it("adds a run built step by step, held to the rules", () => {
    const file = setUp();
    expect(tryAddWorkout(USER, WED, intervals, TODAY, file)).toEqual({ warnings: [] });
    expect(on(file, WED)).toMatchObject({ type: "intervals", distance_m: 9100, added: true });
    expect(tryAddWorkout(USER, THU, { type: "long", blocks: [{ label: "run", distance_m: 20000 }] }, TODAY, file)).toHaveProperty("error");
    expect(tryAddWorkout(USER, THU, { type: "race", distance_m: 5000 }, TODAY, file)).toHaveProperty("error");
    expect(tryAddWorkout(USER, THU, { type: "easy", blocks: [{ label: "run" }] }, TODAY, file)).toHaveProperty("error");
  });
});

describe("changing a long run's type", () => {
  it("is allowed, and says it's no longer checked as one", () => {
    const file = setUp();
    const easy = { type: "easy", distance_m: 14000 };
    expect(checkEditRun(USER, SAT, easy, "one", TODAY, file)).toMatchObject({ warnings: expect.arrayContaining([NOT_LONG]) });
    expect(tryEditRun(USER, SAT, easy, "one", TODAY, file)).toMatchObject({ warnings: expect.arrayContaining([NOT_LONG]) });
    // Said once, when it's changed.
    const again = checkEditRun(USER, SAT, { ...easy, distance_m: 13000 }, "one", TODAY, file);
    expect("warnings" in again && again.warnings).not.toContain(NOT_LONG);
  });

  it("still holds a long run, or one made long, to the 110% limit", () => {
    const file = setUp();
    expect(checkEditRun(USER, SAT, { type: "long", distance_m: 20000 }, "one", TODAY, file)).toHaveProperty("error");
    expect(checkEditRun(USER, TUE, { type: "long", distance_m: 20000 }, "one", TODAY, file)).toHaveProperty("error");
  });
});

describe("trySaveRun and undoEdit", () => {
  it("saves a workout and a swap together, and undoes both", () => {
    const file = setUp();
    tryChange(USER, TUE, 8500, TODAY, TUE, file);
    const before = currentPlan(USER, TODAY, file);
    expect(trySaveRun(USER, TUE, { workout: intervals, scope: "later", to: SAT }, TODAY, file)).toMatchObject({ day: SAT });
    expect(on(file, SAT)).toMatchObject({ type: "intervals", planned_date: TUE });
    expect(on(file, TUE)).toMatchObject({ type: "long", planned_date: SAT });
    expect(on(file, NEXT_TUE)).toMatchObject({ type: "intervals" });
    expect(undoEdit(USER, file)).toEqual({ day: TUE });
    expect(currentPlan(USER, TODAY, file)).toEqual(before);
    expect(undoEdit(USER, file)).toHaveProperty("error");
  });

  it("saves nothing when the move is refused", () => {
    const file = setUp();
    const before = currentPlan(USER, TODAY, file);
    expect(trySaveRun(USER, TUE, { workout: intervals, scope: "one", to: RACE }, TODAY, file)).toHaveProperty("error");
    expect(currentPlan(USER, TODAY, file)).toEqual(before);
  });

  it("saves nothing when the move fails partway", () => {
    const file = setUp();
    const before = currentPlan(USER, TODAY, file);
    writeTable(TABLES.moves, (db) => db.exec("CREATE TRIGGER stuck BEFORE INSERT ON moves BEGIN SELECT RAISE(ABORT, 'stuck'); END"), file);
    expect(() => trySaveRun(USER, TUE, { workout: intervals, scope: "later", to: WED }, TODAY, file)).toThrow("stuck");
    expect(currentPlan(USER, TODAY, file)).toEqual(before);
  });

  it("undoes a reset", () => {
    const file = setUp();
    tryEditRun(USER, TUE, intervals, "one", TODAY, file);
    resetRun(USER, TUE, TODAY, file);
    expect(undoEdit(USER, file)).toEqual({ day: TUE });
    expect(on(file, TUE)).toMatchObject({ type: "intervals", edited: true });
  });

  it("won't undo over anything changed since, a new plan included", () => {
    const file = setUp();
    trySaveRun(USER, TUE, { workout: intervals, scope: "one" }, TODAY, file);
    tryChange(USER, SAT, 13000, TODAY, SAT, file);
    expect(undoEdit(USER, file)).toHaveProperty("error");
    expect(on(file, SAT)).toMatchObject({ distance_m: 13000 });
    resetRun(USER, TUE, TODAY, file);
    savePlan(USER, { ...PLAN, name: "New" }, file);
    expect(undoEdit(USER, file)).toHaveProperty("error");
  });
});
