import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import planJson from "../../data/plan.json";
import { writeTable } from "./activities";
import { tryChange } from "./changes";
import { applyDraft, createDraft, discardDraft, getDraft, goBack, previousPlan, saveDraft, startDraft, type Draft, type DraftError } from "./drafts";
import { tryEditRun } from "./editworkout";
import { saveLiftDay, savedLiftDays } from "./lifts";
import { currentPlan, savedMoves, tryMove } from "./moves";
import { runOn, type Plan, type Run } from "./plan";
import { getPlan, importPlan, savePlan } from "./plans";
import { savedRunDays } from "./rundays";
import { TABLES } from "./scope";
import { addShoe, pickShoe, savedShoes, shoeFor } from "./shoes";
import { mondayOf } from "./week";

const USER = "user-a";
const TODAY = "2026-11-03"; // Tuesday
const [MON, TUE, WED, THU, FRI, SAT, NEXT_TUE, NEXT_SAT] = ["2026-11-02", TODAY, "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-10", "2026-11-14"];

const dir = mkdtempSync(path.join(tmpdir(), "cadent-drafts-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const run = (date: string, distance_m: number, type: Run["type"] = "easy"): Run => ({ date, kind: "run", type, distance_m });
const PLAN: Plan = {
  name: "Mine",
  race: { date: "2026-11-22", distance_m: 21097, goal_time_s: 6600 },
  zones: { z2: [130, 150] },
  weeks: [
    { index: 1, start: MON, cutback: false, sessions: [run(MON, 8000), run(WED, 9000, "tempo"), run(SAT, 14000, "long")] },
    { index: 2, start: "2026-11-09", cutback: false, sessions: [run(NEXT_TUE, 8000), run(NEXT_SAT, 15000, "long")] },
  ],
};

let n = 0;
function setUp(...ran: string[]): string {
  const file = path.join(dir, `${n++}.db`);
  savePlan(USER, PLAN, file);
  writeTable(
    TABLES.activities,
    (db) => ["2026-10-25", MON, ...ran].forEach((d) => db.prepare("INSERT INTO activities VALUES (?, ?, ?, 'running', 14000, 5600, NULL)").run(USER, d, d)),
    file,
  );
  return file;
}
const ok = (result: Draft | DraftError | undefined): Draft => {
  if (!result || "error" in result) throw new Error(result?.error ?? "No draft");
  return result;
};
/** `plan` with the run on `date` replaced by `next`, or taken off. */
const put = (plan: Plan, date: string, next?: Run): Plan => ({
  ...plan,
  weeks: plan.weeks.map((w) => ({
    ...w,
    sessions: [...w.sessions.filter((s) => s.date !== date || s.kind !== "run"), ...(next && w.start === mondayOf(date) ? [next] : [])],
  })),
});
const on = (file: string, date: string, today = TODAY) => runOn(currentPlan(USER, today, file)!, date);

/** Starts a draft and saves it with `next` on `date`. */
function drafted(file: string, date: string, next?: Run): Draft {
  const draft = ok(startDraft(USER, TODAY, file));
  return ok(saveDraft(USER, draft.version, put(draft.plan, date, next), TODAY, file));
}

describe("a draft", () => {
  it("changes nothing until it's applied", () => {
    const file = setUp();
    const draft = drafted(file, WED, run(WED, 10000, "tempo"));
    expect(draft.diff.days).toEqual([{ date: WED, before: { runs: [run(WED, 9000, "tempo")], lifts: [] }, after: { runs: [run(WED, 10000, "tempo")], lifts: [] } }]);
    expect(on(file, WED)).toMatchObject({ distance_m: 9000 });
    expect(applyDraft(USER, draft.version, TODAY, file)).toHaveProperty("plan");
    expect(on(file, WED)).toMatchObject({ distance_m: 10000 });
    expect(getDraft(USER, TODAY, file)).toBeUndefined();
  });

  it("starts from the plan as the runner sees it", () => {
    const file = setUp();
    tryMove(USER, WED, THU, file);
    tryEditRun(USER, SAT, { type: "long", distance_m: 12000 }, "later", TODAY, file);
    const { plan, diff } = ok(startDraft(USER, TODAY, file));
    expect(runOn(plan, WED)).toBeUndefined();
    expect(runOn(plan, THU)).toEqual(run(THU, 9000, "tempo"));
    expect(runOn(plan, SAT)).toEqual(run(SAT, 12000, "long"));
    expect(diff).toEqual({ days: [], weeks: [], details: [] });
  });

  it("keeps two users apart", () => {
    const file = setUp();
    savePlan("user-b", { ...PLAN, name: "B's" }, file);
    const mine = drafted(file, WED);
    expect(getDraft("user-b", TODAY, file)).toBeUndefined();
    expect(saveDraft("user-b", mine.version, mine.plan, TODAY, file)).toMatchObject({ stale: true });
    expect(applyDraft("user-b", mine.version, TODAY, file)).toHaveProperty("error");
    startDraft("user-b", TODAY, file);
    discardDraft("user-b", file);
    applyDraft(USER, ok(getDraft(USER, TODAY, file)).version, TODAY, file);
    expect(getPlan("user-b", file)).toEqual({ ...PLAN, name: "B's" });
    expect(goBack("user-b", TODAY, file)).toHaveProperty("error");
    expect(previousPlan("user-b", file)).toBeUndefined();
  });

  it("can be discarded, and needs a plan to start from", () => {
    const file = setUp();
    drafted(file, WED);
    discardDraft(USER, file);
    expect(getDraft(USER, TODAY, file)).toBeUndefined();
    expect(on(file, WED)).toBeDefined();
    expect(startDraft("user-c", TODAY, file)).toHaveProperty("error");
    expect(saveDraft(USER, "x", PLAN, TODAY, file)).toMatchObject({ stale: true });
  });

  it("can be somebody's first plan", () => {
    const file = path.join(dir, "first.db");
    // Held to the rules like any other: with nothing run yet, the first long run is far over the week's others.
    expect(ok(createDraft(USER, PLAN, MON, false, file)).errors).toMatchObject([{ day: SAT }]);
    discardDraft(USER, file);
    writeTable(TABLES.activities, (db) => db.prepare("INSERT INTO activities VALUES (?, 'r', '2026-10-25', 'running', 14000, 5600, NULL)").run(USER), file);
    const draft = ok(createDraft(USER, PLAN, MON, false, file));
    expect(draft.live).toBeUndefined();
    expect(applyDraft(USER, draft.version, MON, file)).toHaveProperty("plan");
    expect(getPlan(USER, file)).toEqual(PLAN);
    expect(previousPlan(USER, file)).toBeUndefined();
  });

  it("is only replaced when asked", () => {
    const file = setUp();
    drafted(file, WED);
    expect(createDraft(USER, { ...PLAN, name: "Other" }, TODAY, false, file)).toHaveProperty("error");
    expect(ok(createDraft(USER, { ...PLAN, name: "Other" }, TODAY, true, file)).plan.name).toBe("Other");
  });

  it("refuses hostile input without throwing", () => {
    const file = setUp();
    const { version, plan } = ok(startDraft(USER, TODAY, file));
    let deep: unknown = {};
    for (let i = 0; i < 50_000; i++) deep = { steps: [deep] };
    for (const bad of [null, "x", [], {}, { ...plan, weeks: [] }, { ...plan, weeks: deep }, put(plan, WED, { ...run(WED, 9000), blocks: [deep] } as Run), put(plan, WED, { ...run(WED, 9000), blocks: [{ label: "x", reps: 1000, duration_s: 86400 }] })]) {
      expect(saveDraft(USER, version, bad, TODAY, file)).toHaveProperty("error");
    }
    expect(ok(getDraft(USER, TODAY, file)).version).toBe(version);
  });
});

describe("what a draft can't do", () => {
  it("change the past, today once it's run, or a run done early", () => {
    const file = setUp(TUE);
    // Monday's run is done, and Tuesday's took Wednesday's tempo.
    const draft = ok(startDraft(USER, TODAY, file));
    expect(draft.locked).toEqual([TUE, WED]);
    const tried = put(put(put(draft.plan, MON), TUE, run(TUE, 30000)), WED, run(WED, 30000));
    expect(ok(saveDraft(USER, draft.version, tried, TODAY, file)).diff.days).toEqual([]);
  });

  it("change today's run once it was done the day before", () => {
    const file = setUp(TUE);
    // Wednesday's tempo was run on Tuesday, and now it's Wednesday.
    expect(ok(startDraft(USER, WED, file)).locked).toEqual([WED]);
  });

  it("go live with a new safety-rule error", () => {
    const file = setUp();
    const draft = drafted(file, SAT, run(SAT, 20000, "long"));
    expect(draft.errors).toMatchObject([{ code: "LONG_RUN_SPIKE", day: SAT }]);
    expect(applyDraft(USER, draft.version, TODAY, file)).toEqual({ error: expect.stringContaining("Sat, Nov 7") });
    expect(on(file, SAT)).toMatchObject({ distance_m: 14000 });
  });

  it("get round the rules with a distance its steps don't add up to", () => {
    const file = setUp();
    const draft = drafted(file, SAT, { ...run(SAT, 14000, "long"), blocks: [{ label: "run", distance_m: 25000 }] });
    expect(runOn(draft.plan, SAT)).toMatchObject({ distance_m: 25000 });
    expect(draft.errors).toHaveLength(1);
  });

  it("be blamed for an error the plan already has, unless it makes it worse", () => {
    const file = path.join(dir, "already.db");
    savePlan(USER, put(PLAN, NEXT_SAT, run(NEXT_SAT, 30000, "long")), file);
    expect(drafted(file, WED, run(WED, 8000)).errors).toEqual([]);
    expect(drafted(file, NEXT_SAT, run(NEXT_SAT, 31000, "long")).errors).toHaveLength(1);
  });

  it("be applied with no changes", () => {
    const file = setUp();
    expect(applyDraft(USER, ok(startDraft(USER, TODAY, file)).version, TODAY, file)).toHaveProperty("error");
  });
});

describe("applying", () => {
  it("keeps the moves, edits, lift days and shoes of the days left alone", () => {
    const file = setUp();
    const shoe = addShoe(USER, { brand: "Nike", model: "Fly", start_m: 0 }, [], TODAY, file);
    tryMove(USER, WED, THU, file);
    tryEditRun(USER, SAT, { type: "long", distance_m: 14500 }, "one", TODAY, file);
    saveLiftDay(USER, FRI, "Upper", null, file);
    pickShoe(USER, THU, shoe, TODAY, file);
    const draft = drafted(file, NEXT_TUE, run(NEXT_TUE, 7000));
    applyDraft(USER, draft.version, TODAY, file);
    expect(savedMoves(USER, file)).toEqual({ [WED]: THU });
    expect(on(file, SAT)).toMatchObject({ distance_m: 14500, edited: true, planned_distance_m: 14000 });
    expect(savedLiftDays(USER, file)).toEqual({ [FRI]: "Upper" });
    expect(shoeFor(savedShoes(USER, file), currentPlan(USER, TODAY, file), THU)).toMatchObject({ shoe: { id: shoe }, picked: true });
    expect(on(file, NEXT_TUE)).toEqual(run(NEXT_TUE, 7000));
  });

  it("refuses a version the runner wasn't looking at", () => {
    const file = setUp();
    const draft = drafted(file, WED, run(WED, 8000, "tempo"));
    saveDraft(USER, draft.version, put(draft.plan, NEXT_TUE), TODAY, file);
    expect(applyDraft(USER, draft.version, TODAY, file)).toMatchObject({ stale: true });
    expect(saveDraft(USER, draft.version, draft.plan, TODAY, file)).toMatchObject({ stale: true });
  });
});

describe("a draft gone stale", () => {
  it("takes in what changed in the live plan, and asks for another look before applying", () => {
    const file = setUp();
    const draft = drafted(file, WED, run(WED, 8000, "tempo"));
    tryChange(USER, NEXT_TUE, 6000, TODAY, NEXT_TUE, file);
    tryChange(USER, WED, 7000, TODAY, WED, file);
    expect(applyDraft(USER, draft.version, TODAY, file)).toMatchObject({ stale: true });
    const now = ok(getDraft(USER, TODAY, file));
    expect(now.version).not.toBe(draft.version);
    expect(now.clashes).toEqual([WED]);
    expect(now.diff.days.map((d) => d.date)).toEqual([WED]);
    expect(runOn(now.plan, NEXT_TUE)).toMatchObject({ distance_m: 6000 });
    applyDraft(USER, now.version, TODAY, file);
    expect(on(file, NEXT_TUE)).toMatchObject({ distance_m: 6000, planned_distance_m: 8000 });
    expect(on(file, WED)).toEqual(run(WED, 8000, "tempo"));
  });

  it("lets go of days that have gone by", () => {
    const file = setUp();
    drafted(file, WED, run(WED, 8000, "tempo"));
    expect(ok(getDraft(USER, THU, file)).diff.days).toEqual([]);
  });
});

describe("goBack", () => {
  it("brings back the plan with what was saved over it, and forward again", () => {
    const file = setUp();
    tryMove(USER, WED, THU, file);
    tryEditRun(USER, SAT, { type: "long", distance_m: 13000 }, "later", TODAY, file);
    const [before, edits] = [currentPlan(USER, TODAY, file), savedRunDays(USER, file)];
    const draft = ok(startDraft(USER, TODAY, file));
    applyDraft(USER, ok(saveDraft(USER, draft.version, { ...put(put(draft.plan, THU), SAT), name: "New" }, TODAY, file)).version, TODAY, file);
    const after = currentPlan(USER, TODAY, file);
    expect(previousPlan(USER, file)).toMatchObject({ name: "Mine" });
    expect(goBack(USER, TODAY, file)).toHaveProperty("warnings");
    expect(currentPlan(USER, TODAY, file)).toEqual(before);
    expect([savedMoves(USER, file), savedRunDays(USER, file)]).toEqual([{ [WED]: THU }, edits]);
    goBack(USER, TODAY, file);
    expect(currentPlan(USER, TODAY, file)).toEqual(after);
  });

  it("brings back all of a plan replaced by one that starts later, its past weeks included", () => {
    for (const today of [THU, "2026-11-16"]) {
      const file = setUp();
      const later = { ...PLAN, name: "Wrong file", weeks: [{ index: 1, start: "2026-11-23", cutback: false, sessions: [] }] };
      savePlan(USER, later, file);
      // Sent twice: the first plan is still the one to go back to.
      savePlan(USER, later, file);
      expect(goBack(USER, today, file)).toHaveProperty("warnings");
      expect(getPlan(USER, file)?.weeks.slice(0, 2)).toEqual(PLAN.weeks);
      expect(getPlan(USER, file)?.name).toBe("Mine");
    }
  });

  it("can load a draft whose weeks are all over", () => {
    const file = setUp();
    drafted(file, WED);
    savePlan(USER, { ...PLAN, weeks: [{ index: 1, start: "2026-11-23", cutback: false, sessions: [] }] }, file);
    expect(ok(getDraft(USER, "2026-11-16", file)).plan.weeks).toHaveLength(1);
  });

  it("leaves days that have gone by since", () => {
    const file = setUp();
    applyDraft(USER, drafted(file, WED, run(WED, 8000, "tempo")).version, TODAY, file);
    goBack(USER, "2026-11-09", file);
    expect(on(file, WED, "2026-11-09") ?? runOn(getPlan(USER, file)!, WED)).toMatchObject({ distance_m: 8000 });
  });
});

describe("following the shipped plan", () => {
  const shipped = JSON.stringify(planJson);
  const today = "2026-12-29";
  /** As if data/plan.json changed: the saved plan is an older one, and a load would update it. */
  const age = (file: string) =>
    writeTable(
      "",
      (db) => {
        const { json } = db.prepare("SELECT json FROM plans WHERE user_id = ?").get(USER) as { json: string };
        const plan = JSON.parse(json) as Plan;
        const last = plan.weeks.at(-2)!.sessions.find((s): s is Run => s.kind === "run")!;
        last.distance_m += 500;
        db.prepare("UPDATE plans SET json = ? WHERE user_id = ?").run(JSON.stringify(plan), USER);
        return last;
      },
      file,
    );

  it("carries on while there's only a draft, stops once one is applied, and starts again on going back", () => {
    const file = path.join(dir, "follow.db");
    importPlan(USER, shipped, file);
    const draft = ok(startDraft(USER, today, file));
    const next = draft.plan.weeks.flatMap((w) => w.sessions).find((s): s is Run => s.kind === "run" && s.type === "easy" && s.date > "2027-01-04")!;
    const saved = ok(saveDraft(USER, draft.version, put(draft.plan, next.date, { ...next, distance_m: 7100 }), today, file));

    const aged = age(file);
    expect(runOn(getPlan(USER, file)!, aged.date)?.distance_m).toBe(aged.distance_m - 500);

    expect(applyDraft(USER, ok(getDraft(USER, today, file)).version, today, file)).toHaveProperty("plan");
    expect(saved.diff.days).toHaveLength(1);
    const mine = age(file);
    expect(runOn(getPlan(USER, file)!, mine.date)?.distance_m).toBe(mine.distance_m);

    goBack(USER, today, file);
    const again = age(file);
    expect(runOn(getPlan(USER, file)!, again.date)?.distance_m).toBe(again.distance_m - 500);
  });
});
