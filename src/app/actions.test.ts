import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

// No session cookie: the way a signed-out caller, or one with a made-up cookie, arrives.
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));

const { syncNow } = await import("./actions");
const { allow, disconnectClaude } = await import("./connect/actions");
const { addRunFor, checkEditFor, deleteRunFor, resetRunFor, saveCheckInFor, saveEditFor, undoEditFor } = await import("./run/[date]/actions");
const plan = await import("./plan/actions");
const { connect, disconnect, savePrefs, saveTimeZone } = await import("./settings/actions");
const { removeShoe, saveRunShoe, saveShoe, saveUsualShoe, setRetired } = await import("./shoes/actions");
const { deleteRun, moveRunTo, restoreRun, setLiftDay } = await import("./week/actions");

const form = new FormData();

/** Every server action that works on a user's data, called with no session. */
const GUARDED: Record<string, () => Promise<unknown>> = {
  syncNow: () => syncNow(),
  allow: () => allow({}),
  disconnectClaude: () => disconnectClaude(),
  checkEditFor: () => checkEditFor("2026-11-03", {}, "one"),
  saveEditFor: () => saveEditFor("2026-11-03", { scope: "one" }),
  addRunFor: () => addRunFor("2026-11-04", {}),
  resetRunFor: () => resetRunFor("2026-11-03"),
  undoEditFor: () => undoEditFor(),
  saveCheckInFor: () => saveCheckInFor("2026-11-03", {}, form),
  connect: () => connect({}, form),
  disconnect: () => disconnect(),
  saveTimeZone: () => saveTimeZone(form),
  savePrefs: () => savePrefs(form),
  setLiftDay: () => setLiftDay(undefined, form),
  deleteRunFor: () => deleteRunFor("2026-11-03"),
  deleteRun: () => deleteRun("2026-11-03"),
  restoreRun: () => restoreRun("2026-11-03"),
  moveRunTo: () => moveRunTo("2026-11-03", "2026-11-04"),
  editPlanWith: () => plan.editPlanWith(undefined, { kind: "addWeek" }),
  moveInDraft: () => plan.moveInDraft(undefined, "2026-11-03", "2026-11-04"),
  deleteInDraft: () => plan.deleteInDraft(undefined, "2026-11-03"),
  setLiftInDraft: () => plan.setLiftInDraft(undefined, undefined, form),
  saveRunInDraft: () => plan.saveRunInDraft(undefined, "2026-11-03", { scope: "one" }),
  addRunInDraft: () => plan.addRunInDraft(undefined, "2026-11-04", {}),
  checkRunInDraft: () => plan.checkRunInDraft("2026-11-03", {}, "one"),
  deleteRunFromDraft: () => plan.deleteRunFromDraft(undefined, "2026-11-03", ""),
  undoInDraft: () => plan.undoInDraft("v"),
  discard: () => plan.discard("v"),
  applyPlan: () => plan.applyPlan("v"),
  goBackToPlan: () => plan.goBackToPlan("id"),
  startPlan: () => plan.startPlan(undefined, { name: "", race: { date: "", distance_m: 0, goal_time_s: 0 }, week: [], cutbacks: false }),
  importDraftFrom: () => plan.importDraftFrom(undefined, "{}"),
  instructionsFor: () => plan.instructionsFor({}),
  planText: () => plan.planText(),
  saveShoe: () => saveShoe(undefined, form),
  setRetired: () => setRetired("a", true),
  removeShoe: () => removeShoe("a"),
  saveUsualShoe: () => saveUsualShoe("easy", form),
  saveRunShoe: () => saveRunShoe("2026-11-03", null),
};

describe("server actions", () => {
  it("each refuses a caller who isn't signed in", async () => {
    for (const [name, call] of Object.entries(GUARDED)) {
      await expect(call(), name).rejects.toThrow("REDIRECT /login");
    }
  });

  it("are all listed above, so a new one can't be added without this check", () => {
    // login/actions.ts is the sign-in itself, open by design.
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() && e.name !== "login" ? files(path.join(dir, e.name)) : e.name === "actions.ts" ? [path.join(dir, e.name)] : [],
      );
    const found = files(__dirname).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/export async function (\w+)/g)].map((m) => m[1]),
    );
    expect(found.sort()).toEqual(Object.keys(GUARDED).sort());
  });
});
