import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import planJson from "../../data/plan.json";
import { savedChanges, saveChange } from "./changes";
import { NO_PLAN, getPlan, importCheckedPlan, importPlan, savePlan } from "./plans";
import { saveMove, savedMoves, tryMove } from "./moves";
import { writeTable } from "./activities";
import { saveLiftDay, savedLiftDays } from "./lifts";
import { parsePlan } from "./planfile";
import { savedRunDays, saveEdits, saveRunDay } from "./rundays";
import { TABLES } from "./scope";
import { addDays } from "./week";
import type { Plan } from "./plan";

const dir = mkdtempSync(path.join(tmpdir(), "cadent-plans-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const shipped = JSON.stringify(planJson);

/** A one-week plan under another name, with a run on Tuesday the 3rd. */
function other(name: string): string {
  return JSON.stringify({
    schema: "cadent.plan/v1",
    name,
    race: { date: "2027-05-02", distance_m: 21097, goal_time_s: 6600 },
    zones: {},
    weeks: [{ index: 1, start: "2026-11-02", cutback: false, sessions: [{ date: "2026-11-03", kind: "run", type: "easy", distance_m: 8000 }] }],
  });
}

describe("importPlan", () => {
  it("has no plan until one is imported, then keeps it for that user only", () => {
    const file = path.join(dir, "keep.db");
    expect(getPlan("user-a", file)).toBeUndefined();
    expect(importPlan("user-a", other("A's plan"), file)).toHaveProperty("plan");
    expect(getPlan("user-a", file)?.name).toBe("A's plan");
    expect(getPlan("user-b", file)).toBeUndefined();
  });

  it("gives each user their own plan", () => {
    const file = path.join(dir, "own.db");
    importPlan("user-a", other("A's plan"), file);
    importPlan("user-b", shipped, file);
    expect(getPlan("user-a", file)?.name).toBe("A's plan");
    expect(getPlan("user-b", file)?.weeks).toHaveLength(28);
  });

  it("saves nothing, and says why, when the file is wrong", () => {
    const file = path.join(dir, "bad.db");
    importPlan("user-a", other("Good"), file);
    expect(importPlan("user-a", "{}", file)).toHaveProperty("error");
    expect(getPlan("user-a", file)?.name).toBe("Good");
  });

  it("clears the user's moved runs and changed distances with the plan they belonged to, and nobody else's", () => {
    const file = path.join(dir, "clear.db");
    importPlan("user-a", other("Old"), file);
    saveMove("user-a", "2026-11-03", "2026-11-04", file);
    saveChange("user-a", "2026-11-03", 6000, file);
    saveMove("user-b", "2026-11-03", "2026-11-05", file);

    importPlan("user-a", other("New"), file);
    expect(savedMoves("user-a", file)).toEqual({});
    expect(savedChanges("user-a", file)).toEqual({});
    expect(savedMoves("user-b", file)).toEqual({ "2026-11-03": "2026-11-05" });
  });
});

describe("a user without a plan", () => {
  it("can't move a run, and is told to import one", () => {
    const file = path.join(dir, "none.db");
    expect(tryMove("user-a", "2026-11-03", "2026-11-04", file)).toEqual({ error: NO_PLAN });
  });

  it("can move a run once they have one", () => {
    const file = path.join(dir, "some.db");
    savePlan("user-a", JSON.parse(other("Mine")) as Plan, file);
    expect(tryMove("user-a", "2026-11-03", "2026-11-04", file)).toHaveProperty("warnings");
    expect(savedMoves("user-a", file)).toEqual({ "2026-11-03": "2026-11-04" });
    // user-b has no plan, so nothing of user-a's applies to them.
    expect(tryMove("user-b", "2026-11-03", "2026-11-04", file)).toEqual({ error: NO_PLAN });
  });
});

describe("importCheckedPlan", () => {
  /** A week with an 8 km run on the 3rd and a long run of `long_m` on the 7th. */
  const withLong = (long_m: number) =>
    JSON.stringify({
      ...JSON.parse(other("Claude's plan")),
      weeks: [
        {
          index: 1,
          start: "2026-11-02",
          sessions: [
            { date: "2026-11-03", kind: "run", type: "easy", distance_m: 8000 },
            { date: "2026-11-07", kind: "run", type: "long", distance_m: long_m },
          ],
        },
      ],
    });

  it("imports a plan the safety rules allow", () => {
    const file = path.join(dir, "checked-ok.db");
    expect(importCheckedPlan("user-a", withLong(8500), "2026-11-01", file)).toHaveProperty("plan");
    expect(getPlan("user-a", file)?.name).toBe("Claude's plan");
  });

  it("refuses a plan that adds a safety-rule error from today on, and keeps the old plan", () => {
    const file = path.join(dir, "checked-spike.db");
    importPlan("user-a", other("Old plan"), file);
    const result = importCheckedPlan("user-a", withLong(20000), "2026-11-01", file);
    expect(result).toMatchObject({ error: expect.stringContaining("2026-11-07") });
    expect(getPlan("user-a", file)?.name).toBe("Old plan");
  });

  it("doesn't hold an error on a day already past against the new plan", () => {
    const file = path.join(dir, "checked-past.db");
    expect(importCheckedPlan("user-a", withLong(20000), "2026-11-08", file)).toHaveProperty("plan");
  });

  it("says what's wrong with a malformed file", () => {
    expect(importCheckedPlan("user-a", "{", "2026-11-01", path.join(dir, "checked-bad.db"))).toEqual({ error: "That isn't valid JSON." });
  });
});

describe("following the shipped plan", () => {
  // The shipped plan as an older plan.json had it: one run made longer.
  const older = (() => {
    const plan = JSON.parse(shipped) as Plan;
    const run = plan.weeks[0].sessions.find((s) => s.kind === "run")!;
    if (run.kind === "run") run.distance_m = (run.distance_m ?? 0) + 1000;
    return plan;
  })();
  const firstRun = older.weeks[0].sessions.find((s) => s.kind === "run")!.date;

  it("brings a plan imported from plan.json up to date, keeping moves and lift days", () => {
    const file = path.join(dir, "follow.db");
    importPlan("user-a", shipped, file);
    // As if plan.json changed since: the saved plan is the older one.
    writeTable("", (db) => db.prepare("UPDATE plans SET json = ? WHERE user_id = ?").run(JSON.stringify(older), "user-a"), file);
    saveMove("user-a", firstRun, addDays(firstRun, 1), file);
    saveLiftDay("user-a", firstRun, "Upper", null, file);
    saveChange("user-a", firstRun, 9000, file);
    expect({ plan: getPlan("user-a", file) }).toEqual(parsePlan(shipped));
    expect(savedMoves("user-a", file)).toEqual({ [firstRun]: addDays(firstRun, 1) });
    expect(savedLiftDays("user-a", file)).toEqual({ [firstRun]: "Upper" });
    // That run changed in the new plan, so a distance checked against the old one goes.
    expect(savedChanges("user-a", file)).toEqual({});
  });

  it("drops a run added where the new plan has its own, and the added run's move with it", () => {
    const file = path.join(dir, "follow-added.db");
    importPlan("user-a", shipped, file);
    writeTable("", (db) => db.prepare("UPDATE plans SET json = ? WHERE user_id = ?").run(JSON.stringify(older), "user-a"), file);
    saveRunDay("user-a", firstRun, { date: firstRun, kind: "run", type: "easy", distance_m: 5000, added: true }, [[firstRun, addDays(firstRun, 1)]], file);
    getPlan("user-a", file);
    expect(savedRunDays("user-a", file)).toEqual({});
    expect(savedMoves("user-a", file)).toEqual({});
  });

  it("keeps the move of an edited run the new plan changed, but not the edit", () => {
    const file = path.join(dir, "follow-edited.db");
    importPlan("user-a", shipped, file);
    writeTable("", (db) => db.prepare("UPDATE plans SET json = ? WHERE user_id = ?").run(JSON.stringify(older), "user-a"), file);
    saveMove("user-a", firstRun, addDays(firstRun, 1), file);
    saveEdits("user-a", [{ date: firstRun, kind: "run", type: "easy", distance_m: 5000, edited: true }], file);
    getPlan("user-a", file);
    expect(savedRunDays("user-a", file)).toEqual({});
    expect(savedMoves("user-a", file)).toEqual({ [firstRun]: addDays(firstRun, 1) });
  });

  it("follows a plan adopted before following was kept, if it has the shipped plan's name", () => {
    const file = path.join(dir, "adopted.db");
    writeTable(TABLES.plans, (db) => db.prepare("INSERT INTO plans VALUES (?, ?, ?)").run("user-a", JSON.stringify(older), "then"), file);
    expect({ plan: getPlan("user-a", file) }).toEqual(parsePlan(shipped));
  });

  it("leaves a plan the user imported themselves", () => {
    const file = path.join(dir, "own-plan.db");
    importPlan("user-a", JSON.stringify(older), file);
    expect({ plan: getPlan("user-a", file) }).toEqual(parsePlan(JSON.stringify(older)));
    importPlan("user-b", other("B's plan"), file);
    expect(getPlan("user-b", file)?.name).toBe("B's plan");
  });
});
