import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { writeTable } from "./activities";
import { applyDraft, getDraft, livePlanId, type Draft, type DraftError } from "./drafts";
import { NOT_LONG } from "./editworkout";
import { currentPlan, tryMove } from "./moves";
import { runOn, type Lift, type Plan, type Run } from "./plan";
import { canUndo, checkEdits, dropDraft, editDraft, editPlan, undoDraft, weeksToCopy, type PlanEdit } from "./planedit";
import { savePlan } from "./plans";
import { TABLES } from "./scope";

const USER = "user-a";
const TODAY = "2026-11-03"; // Tuesday
const [W1, W2, W3, W4] = ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"];
const RACE = "2026-11-29";

const run = (date: string, distance_m: number, type: Run["type"] = "easy", more: Partial<Run> = {}): Run => ({ date, kind: "run", type, distance_m, ...more });
const lift = (date: string, name: string): Lift => ({ date, kind: "lift", name });
const PLAN: Plan = {
  name: "Mine",
  race: { date: RACE, distance_m: 21097, goal_time_s: 6600 },
  zones: { z2: [130, 150] },
  weeks: [
    { index: 1, start: W1, cutback: false, sessions: [run(W1, 8000), run("2026-11-04", 9000), run("2026-11-07", 14000, "long")] },
    { index: 2, start: W2, cutback: false, sessions: [run("2026-11-10", 8000, "easy", { duration_s: 3000 }), lift("2026-11-11", "Upper (light)"), run("2026-11-14", 15000, "long")] },
    { index: 3, start: W3, cutback: false, sessions: [run("2026-11-17", 6000)] },
    { index: 4, start: W4, cutback: false, sessions: [run("2026-11-24", 5000), run(RACE, 21097, "race")] },
  ],
};

const edit = (e: PlanEdit, plan = PLAN, locked: string[] = []): Plan => {
  const result = editPlan(plan, e, TODAY, locked);
  if ("error" in result) throw new Error(result.error);
  return result.plan;
};
const week = (plan: Plan, start: string) => plan.weeks.find((w) => w.start === start)!;

describe("editPlan", () => {
  it("moves a run to another week, swapping with one there, and leaves lifts", () => {
    const next = edit({ kind: "move", from: "2026-11-10", to: "2026-11-17" });
    expect(runOn(next, "2026-11-10")).toMatchObject({ distance_m: 6000 });
    expect(runOn(next, "2026-11-17")).toMatchObject({ distance_m: 8000 });
    expect(week(next, W2).sessions.some((s) => s.kind === "lift")).toBe(true);
  });

  it("won't touch the past, a day that's done, or the race", () => {
    expect(editPlan(PLAN, { kind: "move", from: W1, to: "2026-11-05" }, TODAY)).toHaveProperty("error");
    expect(editPlan(PLAN, { kind: "move", from: "2026-11-04", to: W1 }, TODAY)).toHaveProperty("error");
    expect(editPlan(PLAN, { kind: "run", date: "2026-11-04", workout: null }, TODAY, ["2026-11-04"])).toHaveProperty("error");
    expect(editPlan(PLAN, { kind: "run", date: RACE, workout: null }, TODAY)).toHaveProperty("error");
    expect(editPlan(PLAN, { kind: "run", date: RACE, workout: { type: "easy", distance_m: 5000 } }, TODAY)).toHaveProperty("error");
    expect(editPlan(PLAN, { kind: "move", from: "2026-11-24", to: RACE }, TODAY)).toHaveProperty("error");
  });

  it("changes one run, or the later ones of its type too", () => {
    const workout = { type: "easy", distance_m: 7000 };
    expect(runOn(edit({ kind: "run", date: "2026-11-10", workout }), "2026-11-17")).toMatchObject({ distance_m: 6000 });
    const all = edit({ kind: "run", date: "2026-11-10", workout, later: true });
    expect(["2026-11-04", "2026-11-10", "2026-11-17", "2026-11-24"].map((d) => runOn(all, d)!.distance_m)).toEqual([9000, 7000, 7000, 7000]);
    expect(runOn(all, RACE)).toMatchObject({ type: "race" });
  });

  it("edits a time trial before race day, but makes no other run a race", () => {
    const trial = { ...PLAN, weeks: PLAN.weeks.map((w) => (w.start === W2 ? { ...w, sessions: [run("2026-11-10", 5000, "race")] } : w)) };
    const workout = { type: "race", distance_m: 8000 };
    expect(runOn(edit({ kind: "run", date: "2026-11-10", workout }, trial), "2026-11-10")).toMatchObject(workout);
    expect(editPlan(PLAN, { kind: "run", date: "2026-11-10", workout }, TODAY)).toHaveProperty("error");
  });

  it("refuses steps that add up to more than a run can be", () => {
    const workout = { type: "easy", distance_m: 5000, blocks: [{ label: "run", reps: 20, distance_m: 5000 }] };
    expect(editPlan(PLAN, { kind: "run", date: "2026-11-10", workout }, TODAY)).toEqual({ error: expect.stringContaining("50") });
  });

  it("refuses a workout that isn't one", () => {
    expect(editPlan(PLAN, { kind: "run", date: "2026-11-10", workout: { type: "sprint", distance_m: 1 } }, TODAY)).toHaveProperty("error");
  });

  it("sets a day's lift, and keeps the plan's own name for the kind it has", () => {
    expect(week(edit({ kind: "lift", date: "2026-11-11", name: "Upper" }), W2).sessions).toContainEqual(lift("2026-11-11", "Upper (light)"));
    expect(week(edit({ kind: "lift", date: "2026-11-11", name: "Legs" }), W2).sessions).toContainEqual(lift("2026-11-11", "Legs"));
    expect(week(edit({ kind: "lift", date: "2026-11-11", name: "" }), W2).sessions.some((s) => s.kind === "lift")).toBe(false);
  });

  it("makes a week lighter without taking a run under 5 km", () => {
    const next = week(edit({ kind: "lighter", start: W2 }), W2);
    expect(next.cutback).toBe(true);
    expect(next.sessions.filter((s) => s.kind === "run")).toMatchObject([{ distance_m: 6400, duration_s: 2400 }, { distance_m: 11500 }]);
    expect(runOn(edit({ kind: "lighter", start: W4 }), "2026-11-24")).toMatchObject({ distance_m: 5000 });
    expect(runOn(edit({ kind: "lighter", start: W4 }), RACE)).toMatchObject({ distance_m: 21097 });
  });

  it("takes a repeat off a workout whose last step has no length of its own", () => {
    const blocks = [{ label: "warm-up", duration_s: 900 }, { label: "fast", reps: 3, duration_s: 600 }, { label: "cool-down" }];
    const plan = edit({ kind: "run", date: "2026-11-12", workout: { type: "tempo", distance_m: 9000, duration_s: 3300, blocks } });
    const next = runOn(edit({ kind: "lighter", start: W2 }, plan), "2026-11-12")!;
    expect(next.blocks).toMatchObject([{ duration_s: 900 }, { reps: 2, duration_s: 600 }, { label: "cool-down", duration_s: 600 }]);
  });

  it("shortens the steps of a run without repeats to spare, but not its strides", () => {
    const blocks = [{ label: "easy", duration_s: 6600 }, { label: "steady", distance_m: 4000 }, { label: "strides", reps: 2, duration_s: 20, recovery_s: 60 }];
    const plan = edit({ kind: "run", date: "2026-11-14", workout: { type: "long", distance_m: 20000, blocks } });
    const next = runOn(edit({ kind: "lighter", start: W2 }, plan), "2026-11-14")!;
    expect(next.blocks).toMatchObject([{ duration_s: 4980 }, { distance_m: 3000 }, { reps: 2, duration_s: 20 }]);
  });

  it("never copies race week", () => {
    const plan = edit({ kind: "addWeek" });
    expect(weeksToCopy(plan, W4)).toBe(0);
    expect(editPlan(plan, { kind: "copy", start: W4, weeks: 1 }, TODAY)).toHaveProperty("error");
  });

  it("copies a week up to race week, never over it", () => {
    expect(weeksToCopy(PLAN, W2)).toBe(1);
    const next = edit({ kind: "copy", start: W2, weeks: 1 });
    expect(week(next, W3).sessions.map((s) => s.date)).toEqual(["2026-11-17", "2026-11-18", "2026-11-21"]);
    expect(editPlan(PLAN, { kind: "copy", start: W2, weeks: 2 }, TODAY)).toHaveProperty("error");
  });

  it("adds a week at the end, and removes only that one", () => {
    const next = edit({ kind: "addWeek" });
    expect(next.weeks.at(-1)).toEqual({ index: 5, start: "2026-11-30", cutback: false, sessions: [] });
    expect(edit({ kind: "removeWeek", start: "2026-11-30" }, next)).toEqual(PLAN);
    expect(editPlan(PLAN, { kind: "removeWeek", start: W4 }, TODAY)).toHaveProperty("error");
    expect(editPlan(next, { kind: "removeWeek", start: W3 }, TODAY)).toHaveProperty("error");
  });

  it("takes the race's run along when the race day changes", () => {
    const race = { ...PLAN.race, date: "2026-12-06" };
    const next = edit({ kind: "details", name: "Mine", race, zones: PLAN.zones });
    expect(runOn(next, RACE)).toBeUndefined();
    expect(runOn(next, "2026-12-06")).toMatchObject({ type: "race", distance_m: 21097 });
    expect(next.weeks).toHaveLength(5);
    expect(editPlan(PLAN, { kind: "details", name: "Mine", race: { ...race, date: "2026-11-01" }, zones: {} }, TODAY)).toHaveProperty("error");
  });
});

it("won't move the race to a day in a week the plan skips", () => {
  const plan = { ...PLAN, weeks: PLAN.weeks.filter((w) => w.start !== W3) };
  expect(editPlan(plan, { kind: "details", name: "Mine", race: { ...PLAN.race, date: "2026-11-21" }, zones: PLAN.zones }, TODAY)).toHaveProperty("error");
});

const dir = mkdtempSync(path.join(tmpdir(), "cadent-planedit-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
function setUp(): string {
  const file = path.join(dir, `${n++}.db`);
  savePlan(USER, PLAN, file);
  writeTable(
    TABLES.activities,
    (db) => ["2026-10-25", W1].forEach((d) => db.prepare("INSERT INTO activities VALUES (?, ?, ?, 'running', 14000, 5600, NULL)").run(USER, d, d)),
    file,
  );
  return file;
}
const ok = (result: Draft | DraftError | undefined): Draft => {
  if (!result || "error" in result) throw new Error(result?.error ?? "No draft");
  return result;
};
const longer = (date: string, distance_m: number): PlanEdit => ({ kind: "run", date, workout: { type: "easy", distance_m } });

describe("editDraft", () => {
  it("starts a draft with the first edit, and leaves the plan alone until it's applied", () => {
    const file = setUp();
    const draft = ok(editDraft(USER, undefined, [longer("2026-11-10", 9000)], TODAY, file));
    expect(runOn(currentPlan(USER, TODAY, file)!, "2026-11-10")).toMatchObject({ distance_m: 8000 });
    expect(applyDraft(USER, draft.version, TODAY, file)).toHaveProperty("plan");
    expect(runOn(currentPlan(USER, TODAY, file)!, "2026-11-10")).toMatchObject({ distance_m: 9000 });
  });

  it("leaves no draft behind when the first edit is refused", () => {
    const file = setUp();
    expect(editDraft(USER, undefined, [{ kind: "run", date: RACE, workout: null }], TODAY, file)).toHaveProperty("error");
    expect(getDraft(USER, TODAY, file)).toBeUndefined();
  });

  it("refuses an edit made from an older draft", () => {
    const file = setUp();
    const first = ok(editDraft(USER, undefined, [longer("2026-11-10", 9000)], TODAY, file));
    ok(editDraft(USER, first.version, [longer("2026-11-17", 9000)], TODAY, file));
    expect(editDraft(USER, first.version, [longer("2026-11-17", 7000)], TODAY, file)).toMatchObject({ stale: true });
    expect(editDraft(USER, undefined, [longer("2026-11-17", 7000)], TODAY, file)).toMatchObject({ stale: true });
  });

  it("makes several edits all or none", () => {
    const file = setUp();
    const first = ok(editDraft(USER, undefined, [longer("2026-11-10", 9000)], TODAY, file));
    expect(editDraft(USER, first.version, [longer("2026-11-10", 7000), { kind: "move", from: "2026-11-10", to: RACE }], TODAY, file)).toHaveProperty("error");
    expect(runOn(getDraft(USER, TODAY, file)!.plan, "2026-11-10")).toMatchObject({ distance_m: 9000 });
  });

  it("undoes one edit at a time, back to no draft", () => {
    const file = setUp();
    const first = ok(editDraft(USER, undefined, [longer("2026-11-10", 9000)], TODAY, file));
    const second = ok(editDraft(USER, first.version, [longer("2026-11-10", 7000)], TODAY, file));
    const back = ok(undoDraft(USER, second.version, TODAY, file));
    expect(runOn(back.plan, "2026-11-10")).toMatchObject({ distance_m: 9000 });
    expect(canUndo(USER, second.version)).toBe(false);
    expect(undoDraft(USER, back.version, TODAY, file)).toBeUndefined();
    expect(getDraft(USER, TODAY, file)).toBeUndefined();
  });

  it("doesn't undo past a change made to the plan itself", () => {
    const file = setUp();
    ok(editDraft(USER, undefined, [longer("2026-11-10", 9000)], TODAY, file));
    expect(tryMove(USER, "2026-11-17", "2026-11-18", file)).not.toHaveProperty("error");
    const merged = getDraft(USER, TODAY, file)!;
    const next = ok(editDraft(USER, merged.version, [longer("2026-11-24", 7000)], TODAY, file));
    const back = ok(undoDraft(USER, next.version, TODAY, file));
    expect(canUndo(USER, back.version)).toBe(false);
    expect(back.diff.days.map((d) => d.date)).toEqual(["2026-11-10"]);
  });

  it("only discards the draft that was being looked at", () => {
    const file = setUp();
    const first = ok(editDraft(USER, undefined, [longer("2026-11-10", 9000)], TODAY, file));
    const second = ok(editDraft(USER, first.version, [longer("2026-11-17", 9000)], TODAY, file));
    expect(dropDraft(USER, first.version, TODAY, file)).toMatchObject({ stale: true });
    expect(getDraft(USER, TODAY, file)).toBeDefined();
    expect(dropDraft(USER, second.version, TODAY, file)).toBeUndefined();
    expect(getDraft(USER, TODAY, file)).toBeUndefined();
  });

  it("names the live plan anew when it changes", () => {
    const file = setUp();
    const draft = ok(editDraft(USER, undefined, [longer("2026-11-10", 9000)], TODAY, file));
    applyDraft(USER, draft.version, TODAY, file);
    const applied = livePlanId(USER, TODAY, file);
    expect(livePlanId(USER, TODAY, file)).toBe(applied);
    tryMove(USER, "2026-11-17", "2026-11-18", file);
    expect(livePlanId(USER, TODAY, file)).not.toBe(applied);
  });

  it("can't apply a long run over the 110% limit, but lets it be drafted", () => {
    const file = setUp();
    const edits: PlanEdit[] = [{ kind: "run", date: "2026-11-14", workout: { type: "long", distance_m: 20000 } }];
    const checked = checkEdits(USER, edits, "2026-11-14", TODAY, file);
    expect(checked).toMatchObject({ warnings: [expect.stringContaining("limit")] });
    const draft = ok(editDraft(USER, undefined, edits, TODAY, file));
    expect(draft.errors).toHaveLength(1);
    expect(applyDraft(USER, draft.version, TODAY, file)).toHaveProperty("error");
  });

  it("says when a long run stops being checked as one", () => {
    const file = setUp();
    expect(checkEdits(USER, [{ kind: "run", date: "2026-11-14", workout: { type: "easy", distance_m: 15000 } }], "2026-11-14", TODAY, file)).toMatchObject({
      warnings: expect.arrayContaining([NOT_LONG]),
    });
    expect(getDraft(USER, TODAY, file)).toBeUndefined();
  });
});
