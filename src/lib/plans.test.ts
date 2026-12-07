import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import planJson from "../../data/plan.json";
import { savedChanges, saveChange } from "./changes";
import { NO_PLAN, getPlan, importPlan, savePlan } from "./plans";
import { saveMove, savedMoves, tryMove } from "./moves";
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
