import { describe, expect, it } from "vitest";

import { compose, flat, mergeDraft, planDiff, samePlan, withLocked } from "./draftplan";
import type { Plan, Run, Session } from "./plan";
import { cleanPlan } from "./planfile";
import type { Layers } from "./plans";
import { addDays } from "./week";

const START = "2026-11-02";
const day = (n: number) => addDays(START, n);

const run = (n: number, distance_m: number, type: Run["type"] = "easy"): Run => ({ date: day(n), kind: "run", type, distance_m });
const plan = (weeks: Session[][], name = "Plan"): Plan => {
  const clean = cleanPlan({
    name,
    race: { date: "2027-05-02", distance_m: 21097, goal_time_s: 6600 },
    zones: {},
    weeks: weeks.map((sessions, i) => ({ index: i + 1, start: day(i * 7), cutback: false, sessions })),
  });
  if ("error" in clean) throw new Error(clean.error);
  return clean.plan;
};
const layers = (written: Plan, over: Partial<Layers> = {}): Layers => ({ plan: written, runDays: {}, changes: {}, moves: {}, liftDays: {}, picks: {}, ...over });
const base = plan([[run(1, 8000), run(3, 9000, "tempo"), run(5, 14000, "long")], [run(8, 8500), run(12, 15000, "long")]]);

/** The same plan with the runs on day `n` replaced. */
const put = (p: Plan, n: number, ...runs: Run[]): Plan =>
  plan(p.weeks.map((w) => [...w.sessions.filter((s) => s.date !== day(n) || s.kind !== "run"), ...runs.filter((r) => w.start <= r.date && r.date <= addDays(w.start, 6))]));

describe("compose", () => {
  it("keeps what's saved on days the draft leaves alone, and writes the rest into the plan", () => {
    const saved = layers(base, {
      moves: { [day(1)]: day(2) },
      changes: { [day(8)]: 7000 },
      runDays: { [day(3)]: { ...run(3, 6000), edited: true }, [day(6)]: { ...run(6, 5000), added: true } },
      liftDays: { [day(4)]: "Upper", [day(9)]: "Legs" },
    });
    const target = put(flat(saved), 8, run(8, 6500));
    const next = compose(saved, target);
    expect(samePlan(flat(next), target)).toBe(true);
    expect(next).toMatchObject({ moves: saved.moves, runDays: saved.runDays, liftDays: saved.liftDays, changes: {} });
    expect(next.plan.weeks[0]).toEqual(base.weeks[0]);
  });

  it("writes out both days of a moved run once either changes", () => {
    const saved = layers(base, { moves: { [day(1)]: day(2) }, picks: { [day(1)]: "shoe" } });
    const target = put(flat(saved), 2, run(2, 7000));
    const next = compose(saved, target);
    expect(next.moves).toEqual({});
    expect(samePlan(next.plan, target)).toBe(true);
    // The pick was kept under the day the run was planned, which is now the day it's on.
    expect(next.picks).toEqual({ [day(2)]: "shoe" });
  });

  it("sends a picked pair with its run, and drops it with a deleted one", () => {
    const saved = layers(base, { picks: { [day(1)]: "a", [day(3)]: "b" } });
    const swapped = put(put(base, 1, run(1, 9000, "tempo")), 3, run(3, 8000));
    expect(compose(saved, swapped).picks).toEqual({ [day(3)]: "a", [day(1)]: "b" });
    expect(compose(saved, put(base, 1)).picks).toEqual({ [day(3)]: "b" });
  });

  it("always reads as the draft did, whatever was saved over the plan", () => {
    // A small seeded generator, so a failure repeats.
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    let kept = 0;
    for (let round = 0; round < 400; round++) {
      const saved = layers(base);
      for (let i = rand(4); i > 0; i--) saved.moves[day([1, 3, 5, 8, 12][rand(5)])] = day(rand(16));
      for (let i = rand(3); i > 0; i--) saved.changes[day(rand(14))] = 5000 + rand(5000);
      for (let i = rand(3); i > 0; i--) {
        const n = rand(14);
        saved.runDays[day(n)] = [null, { ...run(n, 6000), added: true as const }, { ...run(n, 6100), edited: true as const }][rand(3)];
      }
      for (let i = rand(3); i > 0; i--) saved.liftDays[day(rand(14))] = rand(2) ? "Upper" : null;
      for (let i = rand(3); i > 0; i--) saved.picks[day(rand(14))] = `shoe-${i}`;
      let target = flat(saved);
      for (let i = rand(4); i > 0; i--) {
        const n = rand(14);
        target = put(target, n, ...(rand(3) ? [run(n, 5000 + rand(9000))] : []));
      }
      if (rand(6) === 0) target = plan([target.weeks[0].sessions]);
      const next = compose(saved, target);
      expect(samePlan(flat(next), target), `round ${round}`).toBe(true);
      if (Object.keys(next.moves).length + Object.keys(next.runDays).length > 0) kept++;
    }
    expect(kept).toBeGreaterThan(50);
  });
});

describe("mergeDraft", () => {
  it("takes the live plan's changes where the draft made none, and says where both did", () => {
    const draft = put(put(base, 1, run(1, 7000)), 3, run(3, 7500));
    const live = put(put(base, 3, run(3, 10000)), 8, run(8, 9500));
    const { plan: merged, clashes } = mergeDraft(base, draft, live);
    expect(clashes).toEqual([day(3)]);
    expect(samePlan(merged, put(draft, 8, run(8, 9500)))).toBe(true);
    // The same change in both isn't a clash.
    expect(mergeDraft(base, draft, draft).clashes).toEqual([]);
  });

  it("doesn't double a run moved in the live plan that the draft moved or changed too", () => {
    const tempo = (n: number) => run(n, 9000, "tempo");
    const live = put(put(base, 3), 6, tempo(6));
    for (const draft of [put(put(base, 3), 4, tempo(4)), put(base, 3, run(3, 7000, "tempo")), put(base, 3)]) {
      const merged = mergeDraft(base, draft, live);
      expect(samePlan(merged.plan, draft)).toBe(true);
      expect(merged.clashes).toContain(day(6));
    }
    // Left alone by the draft, the move comes through, and so do changes to other days.
    expect(samePlan(mergeDraft(base, put(base, 8), live).plan, put(live, 8))).toBe(true);
  });

  it("follows weeks added to and removed from either", () => {
    const longer = plan([...base.weeks.map((w) => w.sessions), [run(15, 8000)]]);
    const shorter = plan([base.weeks[0].sessions]);
    expect(samePlan(mergeDraft(base, base, longer).plan, longer)).toBe(true);
    expect(samePlan(mergeDraft(base, longer, base).plan, longer)).toBe(true);
    expect(samePlan(mergeDraft(base, shorter, base).plan, shorter)).toBe(true);
    expect(samePlan(mergeDraft(base, base, shorter).plan, shorter)).toBe(true);
  });
});

describe("withLocked", () => {
  it("keeps past and done days, and the week under way, as they are", () => {
    const draft = put(put(put(base, 1, run(1, 1000)), 3, run(3, 1000)), 5, run(5, 1000));
    const locked = withLocked(draft, base, day(2), [day(3)]);
    expect(samePlan(locked, put(base, 5, run(5, 1000)))).toBe(true);
    const later = cleanPlan({ ...base, weeks: [{ ...base.weeks[1], index: 1 }] }) as { plan: Plan };
    expect(samePlan(withLocked(later.plan, base, day(2)), base)).toBe(true);
  });
});

describe("withLocked against a plan that doesn't cover the same weeks", () => {
  const later = (weeks: number) => ({ ...base, weeks: plan([[], [], [run(15, 8000)]]).weeks.slice(-weeks) });
  it("keeps a plan's own past only when going back to it, and never leaves it without weeks", () => {
    expect(samePlan(withLocked(base, later(1), day(10), [], true), { ...base, weeks: [...base.weeks] })).toBe(true);
    expect(withLocked(base, later(1), day(10)).weeks).toHaveLength(1);
    expect(withLocked(base, later(1), day(14)).weeks).toHaveLength(1);
  });
});

describe("planDiff", () => {
  it("lists the days, weeks and details that differ", () => {
    const after = { ...put(base, 1, run(1, 7000)), name: "New", weeks: [{ ...put(base, 1, run(1, 7000)).weeks[0], cutback: true }] };
    const diff = planDiff(base, after);
    expect(diff.days.map((d) => d.date)).toEqual([day(1), day(8), day(12)]);
    expect(diff.weeks).toEqual([{ start: START, change: "cutback" }, { start: day(7), change: "removed" }]);
    expect(diff.details).toEqual(["name"]);
  });
});
