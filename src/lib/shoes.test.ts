import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { writeTable } from "./activities";
import { currentPlan, tryMove } from "./moves";
import type { Plan } from "./plan";
import { savePlan } from "./plans";
import { TABLES } from "./scope";
import type { ShoeKind } from "./shoekinds";
import { addShoe, deleteShoe, editShoe, parseShoe, pickShoe, retireShoe, savedShoes, setUsualShoe, settleShoes, shoeFor, shoesOf, usualShoes } from "./shoes";

const USER = "user-a";
const [MON, TUE, WED, THU, SAT] = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-07"];

const dir = mkdtempSync(path.join(tmpdir(), "cadent-shoes-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const PLAN: Plan = {
  name: "Test",
  race: { date: "2026-11-15", distance_m: 21097, goal_time_s: 6600 },
  zones: {},
  weeks: [
    {
      index: 1,
      start: MON,
      cutback: false,
      sessions: [
        { date: TUE, kind: "run", type: "easy", distance_m: 8000 },
        { date: SAT, kind: "run", type: "long", distance_m: 14000 },
      ],
    },
  ],
};

let n = 0;
function setUp(): string {
  const file = path.join(dir, `${n++}.db`);
  savePlan(USER, PLAN, file);
  return file;
}
/** Records a 10 km, 50 minute run on `day`. */
const ran = (file: string, day: string) =>
  writeTable(TABLES.activities, (db) => void db.prepare("INSERT INTO activities VALUES (?, ?, ?, 'running', 10000, 3000, NULL)").run(USER, day, day), file);
const add = (file: string, model: string, kinds: ShoeKind[], today = MON, start_m = 0) =>
  addShoe(USER, { brand: "Nike", model, start_m }, kinds, today, file);
const worn = (file: string, id: string, today = SAT) => shoesOf(USER, currentPlan(USER, today, file), today, file).worn.find((s) => s.id === id)!;
const on = (file: string, day: string, today = MON) => shoeFor(savedShoes(USER, file), currentPlan(USER, today, file), day);

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

describe("parseShoe", () => {
  it("reads the distance in the user's units, empty as none", () => {
    expect(parseShoe(form({ brand: "Li-Ning", model: " Feidian 5 ", start: "180.5" }), "km")).toEqual({ brand: "Li-Ning", model: "Feidian 5", start_m: 180500 });
    expect(parseShoe(form({ brand: "Nike", model: "Vomero Plus", start: "100" }), "mi")).toMatchObject({ start_m: 160934 });
    expect(parseShoe(form({ brand: "Nike", model: "Vomero Plus", start: "" }), "km")).toMatchObject({ start_m: 0 });
  });

  it("refuses a missing name or a distance that makes no sense", () => {
    for (const bad of [{ model: "X" }, { brand: "Nike" }, { brand: "Nike", model: "X", start: "-1" }, { brand: "Nike", model: "X", start: "lots" }, { brand: "Nike", model: "X", start: "99999" }]) {
      expect(parseShoe(form(bad as Record<string, string>), "km")).toHaveProperty("error");
    }
  });
});

describe("totals", () => {
  it("adds runs of its kinds to what was already on it", () => {
    const file = setUp();
    const easy = add(file, "Vomero Plus", ["easy"], MON, 100_000);
    const long = add(file, "Pegasus", ["long"]);
    ran(file, TUE);
    ran(file, SAT);
    // No runs to go by when it was added, so its 100 km count at 6:30 /km.
    expect(worn(file, easy)).toMatchObject({ distance_m: 110_000, duration_s: 39_000 + 3000, runs: 1 });
    expect(worn(file, long)).toMatchObject({ distance_m: 10_000, duration_s: 3000, runs: 1 });
  });

  it("leaves out runs from before it was added, today's included", () => {
    const file = setUp();
    ran(file, MON);
    ran(file, TUE);
    const id = add(file, "Vomero Plus", ["easy"], TUE);
    expect(worn(file, id).runs).toBe(0);
    ran(file, WED);
    expect(worn(file, id).runs).toBe(1);
  });

  it("keeps old runs in the old pair when the usual pair changes", () => {
    const file = setUp();
    const old = add(file, "Old", ["easy", "long"]);
    ran(file, TUE);
    const next = add(file, "New", []);
    // Thursday's run is the week's next one not done, the long run.
    setUsualShoe(USER, "long", next, TUE, file);
    ran(file, THU);
    expect([worn(file, old).runs, worn(file, next).runs]).toEqual([1, 1]);
  });

  it("keeps runs in their pair when a new plan replaces the old one", () => {
    const file = setUp();
    const long = add(file, "Long", ["long"]);
    const easy = add(file, "Easy", ["easy"]);
    ran(file, TUE);
    ran(file, SAT);
    settleShoes(USER, SAT, file);
    savePlan(USER, { ...PLAN, weeks: [{ index: 1, start: "2026-11-09", cutback: false, sessions: [] }] }, file);
    expect([worn(file, long).runs, worn(file, easy).runs]).toEqual([1, 1]);
  });
});

describe("pickShoe", () => {
  it("changes one run before it's done, and follows it to another day", () => {
    const file = setUp();
    const usual = add(file, "Usual", ["easy"]);
    const other = add(file, "Other", []);
    expect(pickShoe(USER, TUE, other, MON, file)).toBe(true);
    expect(on(file, TUE)).toMatchObject({ shoe: { id: other }, picked: true });
    tryMove(USER, TUE, WED, file);
    expect(on(file, WED).shoe?.id).toBe(other);
    ran(file, WED);
    expect([worn(file, usual).runs, worn(file, other).runs]).toEqual([0, 1]);
  });

  it("changes one run after it's done, to another pair or none", () => {
    const file = setUp();
    const usual = add(file, "Usual", ["easy"]);
    const other = add(file, "Other", []);
    ran(file, TUE);
    ran(file, THU);
    pickShoe(USER, THU, other, THU, file);
    expect([worn(file, usual).runs, worn(file, other).runs]).toEqual([1, 1]);
    pickShoe(USER, TUE, null, THU, file);
    expect(worn(file, usual).runs).toBe(0);
  });

  it("refuses a day without a run, and a pair that isn't theirs or is retired", () => {
    const file = setUp();
    const id = add(file, "Mine", []);
    const theirs = addShoe("user-b", { brand: "Nike", model: "Theirs", start_m: 0 }, [], MON, file);
    expect(pickShoe(USER, WED, id, MON, file)).toBe(false);
    expect(pickShoe(USER, TUE, theirs, MON, file)).toBe(false);
    retireShoe(USER, id, true, MON, file);
    expect(pickShoe(USER, TUE, id, MON, file)).toBe(false);
  });
});

describe("retiring, editing and deleting", () => {
  it("keeps a retired pair's runs but wears it for nothing more", () => {
    const file = setUp();
    const id = add(file, "Old", ["easy", "long"]);
    ran(file, TUE);
    pickShoe(USER, SAT, id, TUE, file);
    retireShoe(USER, id, true, TUE, file);
    expect(usualShoes(savedShoes(USER, file))).toMatchObject({ easy: null, long: null });
    expect(on(file, SAT, TUE).shoe).toBeUndefined();
    expect(worn(file, id)).toMatchObject({ retired: true, runs: 1 });
  });

  it("lets go of a run picked for it that has since rolled to a later day", () => {
    const file = setUp();
    const id = add(file, "Old", []);
    pickShoe(USER, TUE, id, MON, file);
    expect(on(file, WED, WED).shoe?.id).toBe(id); // not done on Tuesday
    retireShoe(USER, id, true, WED, file);
    expect(on(file, WED, WED).shoe).toBeUndefined();
  });

  it("works the time out again only when the distance changes", () => {
    const file = setUp();
    const id = add(file, "Vomero", [], MON, 100_000);
    ran(file, TUE); // the usual pace is now 5:00 /km
    editShoe(USER, id, { brand: "Nike", model: "Vomero Plus", start_m: 100_000 }, "km", TUE, file);
    expect(worn(file, id)).toMatchObject({ model: "Vomero Plus", duration_s: 39_000 });
    editShoe(USER, id, { brand: "Nike", model: "Vomero Plus", start_m: 200_000 }, "km", TUE, file);
    expect(worn(file, id)).toMatchObject({ distance_m: 200_000, duration_s: 60_000 });
  });

  it("deletes only a pair with no runs", () => {
    const file = setUp();
    const used = add(file, "Used", ["easy"]);
    const mistake = add(file, "Mistake", ["long"]);
    ran(file, TUE);
    deleteShoe(USER, used, TUE, file);
    deleteShoe(USER, mistake, TUE, file);
    expect(savedShoes(USER, file).shoes.map((s) => s.id)).toEqual([used]);
  });
});
