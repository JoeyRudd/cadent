import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import planJson from "../../data/plan.json";
import { writeTable } from "./activities";
import { aiInstructions, EXAMPLE, exportPlan, findPlan, fixRequest, importDraft, MAX_PASTE_CHARS } from "./aiplan";
import { validate } from "./rules";
import { applyDraft, type Draft } from "./drafts";
import { allSessions, type Plan, type Run } from "./plan";
import { parsePlan, planFile } from "./planfile";
import { getPlan, importPlan } from "./plans";
import { tryEditRun } from "./editworkout";
import { tryMove } from "./moves";
import { TABLES } from "./scope";
import { pacesFor, stepTotals } from "./steps";

const USER = "user-a";
const TODAY = "2026-12-29";
const dir = mkdtempSync(path.join(tmpdir(), "cadent-aiplan-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let n = 0;
function setUp(): string {
  const file = path.join(dir, `${n++}.db`);
  importPlan(USER, JSON.stringify(planJson), file);
  writeTable(
    TABLES.activities,
    (db) => {
      const add = db.prepare("INSERT INTO activities VALUES (?, ?, ?, 'running', ?, ?, ?)");
      add.run(USER, "r1", "2026-12-26", 16321, 6400, 151);
      add.run("user-b", "r2", "2026-12-26", 12345, 5000, 163);
    },
    file,
  );
  return file;
}
const answer = (plan: unknown) => `Here's your {new} plan!\n\n\`\`\`json\n${JSON.stringify(plan, null, 2)}\n\`\`\`\n\nIt's "easier" now :}`;
/** The plan's JSON from the instructions, as an AI would send it back. */
const sentBack = (text: string) => JSON.parse(text.slice(text.lastIndexOf('{"schema"'))) as Plan;

describe("findPlan", () => {
  it("finds the plan with chat around it, and the last one in a whole conversation", () => {
    expect(findPlan(answer(planJson))).toEqual(parsePlan(JSON.stringify(planJson)));
    expect(findPlan(planFile(EXAMPLE))).toEqual({ plan: EXAMPLE });
    expect(findPlan(`${answer(planJson)}\n${planFile(EXAMPLE)}`)).toEqual({ plan: EXAMPLE });
  });

  it("copes with curly quotes and trailing commas", () => {
    const text = planFile(EXAMPLE).replace(/"([^"]*)"/g, "\u201c$1\u201d").replace(/\]\}$/, "],}");
    expect(findPlan(text)).toEqual({ plan: EXAMPLE });
  });

  it("says when there's no plan, or it's cut off, or it's wrong", () => {
    expect(findPlan("Sure! What days do you run?")).toEqual({ error: expect.stringContaining("no plan") });
    expect(findPlan(answer(planJson).slice(0, 5000))).toEqual({ error: expect.stringContaining("cut off") });
    // The last answer breaks off: the complete plan before it isn't the one meant.
    expect(findPlan(`${planFile(EXAMPLE)}\n${answer(planJson).slice(0, 5000)}`)).toEqual({ error: expect.stringContaining("cut off") });
    const wrong = structuredClone(EXAMPLE) as unknown as { weeks: { sessions: { type: string }[] }[] };
    wrong.weeks[0].sessions[0].type = "jog";
    expect(findPlan(JSON.stringify({ schema: "cadent.plan/v1", ...wrong }))).toEqual({ error: expect.stringMatching(/^Week 1, Tue, Jan 5/) });
  });

  it("answers hostile text quickly, without throwing", () => {
    const started = performance.now();
    for (const text of ["{".repeat(400_000), '{"weeks":'.repeat(50_000), `{"weeks":${"[".repeat(200_000)}${"]".repeat(200_000)}}`, '{"weeks":[],"__proto__":{"x":1}}', '"{'.repeat(200_000), "x".repeat(MAX_PASTE_CHARS + 1)]) {
      expect(findPlan(text)).toHaveProperty("error");
    }
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe("the example shown to the AI", () => {
  it("is a valid plan that keeps the rules, with a distance its steps add up to", () => {
    expect(parsePlan(planFile(EXAMPLE))).toEqual({ plan: EXAMPLE });
    expect(validate(allSessions(EXAMPLE), []).filter((f) => f.severity === "error")).toEqual([]);
    const workout = allSessions(EXAMPLE).find((s): s is Run => s.kind === "run" && !!s.blocks)!;
    expect(Math.abs(stepTotals(workout.blocks!, pacesFor(EXAMPLE)).distance_m - workout.distance_m)).toBeLessThan(500);
  });
});

describe("aiInstructions", () => {
  it("leaves out recent runs and heart rates unless asked", () => {
    const file = setUp();
    const text = aiInstructions(USER, TODAY, {}, file);
    expect(text).toContain("110%");
    expect(text).toContain("2027-05-02");
    for (const secret of ["16321", "hr_ceiling\":", "158", "Recent runs", USER]) expect(text, secret).not.toContain(secret);
    expect(aiInstructions(USER, TODAY, { recentRuns: true }, file)).toMatch(/16321 m in 6400 s, 6:32 per km$/m);
    const all = aiInstructions(USER, TODAY, { recentRuns: true, heartRate: true }, file);
    expect(all).toContain("average heart rate 151");
    expect(all).toContain('"z2":[142,158]');
    expect(all).not.toContain("12345");
  });

  it("sends the plan from this week on, which comes back as no change", () => {
    const file = setUp();
    for (const heartRate of [false, true]) {
      const back = sentBack(aiInstructions(USER, TODAY, { heartRate }, file));
      expect(back.weeks[0].start).toBe("2026-12-28");
      expect(importDraft(USER, answer(back), TODAY, false, file)).toEqual({ error: "That's the same as your plan now." });
    }
  });

  it("works with no plan yet", () => {
    const text = aiInstructions("user-c", TODAY, { recentRuns: true, heartRate: true }, setUp());
    expect(text).toContain("cadent.plan/v1");
    expect(text).not.toContain("The plan as it is now");
  });
});

describe("importDraft", () => {
  it("makes a draft with only what the AI changed, heart-rate limits put back", () => {
    const file = setUp();
    const back = sentBack(aiInstructions(USER, TODAY, {}, file));
    const easy = allSessions(back).find((s): s is Run => s.kind === "run" && s.type === "easy" && s.date > "2027-01-04")!;
    easy.distance_m -= 1000;
    const draft = importDraft(USER, answer(back), TODAY, false, file) as Draft;
    expect(draft.diff).toMatchObject({ days: [{ date: easy.date }], weeks: [], details: [] });
    expect(getPlan(USER, file)).toEqual((parsePlan(JSON.stringify(planJson)) as { plan: Plan }).plan);
    expect(applyDraft(USER, draft.version, TODAY, file)).toHaveProperty("plan");
    expect(importDraft("user-b", answer(back), TODAY, false, file)).toHaveProperty("version");
  });

  it("leaves heart-rate limits out when the AI was told them and took them away", () => {
    const file = setUp();
    const back = JSON.parse(aiInstructions(USER, TODAY, { heartRate: true }, file).split("The plan as it is now:\n")[1], (k, v) => (k === "hr_ceiling" ? undefined : v));
    const draft = importDraft(USER, answer(back), TODAY, false, file) as Draft;
    expect(draft.diff.days.length).toBeGreaterThan(5);
    expect(JSON.stringify(draft.plan.weeks.slice(-10))).not.toContain("hr_ceiling");
  });

  it("refuses a plan that's all in the past, and passes on what's wrong with one", () => {
    const file = setUp();
    expect(importDraft(USER, planFile({ ...EXAMPLE }), "2027-02-01", false, file)).toEqual({ error: expect.stringContaining("in the past") });
    expect(importDraft(USER, "hello", TODAY, false, file)).toHaveProperty("error");
  });
});

describe("exportPlan", () => {
  it("reads back unchanged, edits and moves included", () => {
    const file = setUp();
    tryEditRun(USER, "2027-01-06", { type: "tempo", blocks: EXAMPLE.weeks[0].sessions.flatMap((s) => (s.kind === "run" ? (s.blocks ?? []) : [])) }, "one", TODAY, file);
    tryMove(USER, "2027-01-06", "2027-01-07", file);
    const text = exportPlan(USER, file)!;
    const { plan } = parsePlan(text) as { plan: Plan };
    expect(planFile(plan)).toBe(text);
    expect(allSessions(plan).find((s) => s.date === "2027-01-07" && s.kind === "run")).toMatchObject({ blocks: [{ lap_button: true }, {}, { steps: [{}, {}] }, {}] });
    expect(importDraft(USER, text, TODAY, false, file)).toEqual({ error: "That's the same as your plan now." });
    expect(exportPlan("user-c", file)).toBeUndefined();
  });
});

describe("fixRequest", () => {
  it("lists every problem", () => {
    expect(fixRequest({ error: "A", errors: ["A", "B"] })).toContain("- A\n- B");
    expect(fixRequest({ error: "A" })).toContain("- A");
  });
});
