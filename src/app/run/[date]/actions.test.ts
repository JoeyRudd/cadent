import { beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ redirect: () => {} }));
vi.mock("next/cache", () => ({ refresh: () => refresh() }));
vi.mock("@/lib/session", () => ({ verifySession: async () => ({ id: "u1", timeZone: "UTC" }) }));
vi.mock("@/lib/checkins", () => ({}));
vi.mock("@/lib/editdays", () => ({}));

const trySaveRun = vi.fn();
const checkEditRun = vi.fn();
vi.mock("@/lib/editworkout", () => ({ trySaveRun: (...args: unknown[]) => trySaveRun(...args), checkEditRun: (...args: unknown[]) => checkEditRun(...args) }));

const { checkEditFor, saveEditFor } = await import("./actions");

const DAY = "2026-11-03";
const EDIT = { workout: { type: "easy", distance_m: 9000 }, scope: "one" as const };

beforeEach(() => {
  refresh.mockReset();
  trySaveRun.mockReset();
  checkEditRun.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("saveEditFor", () => {
  it("saves for the signed-in user and refreshes the pages", async () => {
    trySaveRun.mockReturnValue({ day: DAY, warnings: ["Long for this week."] });
    expect(await saveEditFor(DAY, EDIT)).toEqual({ day: DAY, warnings: ["Long for this week."] });
    expect(trySaveRun.mock.calls[0].slice(0, 3)).toEqual(["u1", DAY, EDIT]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("says why when it's refused or fails, without refreshing", async () => {
    trySaveRun.mockReturnValue({ error: "Too long." });
    expect(await saveEditFor(DAY, EDIT)).toEqual({ error: "Too long." });
    trySaveRun.mockImplementation(() => {
      throw new Error("disk full");
    });
    expect(await saveEditFor(DAY, EDIT)).toEqual({ error: "Couldn't save. Try again in a moment." });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("checkEditFor", () => {
  it("hands back the rules' notes, and nothing when they can't be read", async () => {
    checkEditRun.mockReturnValue({ run: {}, days: [DAY], warnings: ["Note."] });
    expect(await checkEditFor(DAY, {}, "one")).toEqual({ warnings: ["Note."] });
    checkEditRun.mockImplementation(() => {
      throw new Error("disk full");
    });
    expect(await checkEditFor(DAY, {}, "one")).toEqual({ warnings: [] });
  });
});
