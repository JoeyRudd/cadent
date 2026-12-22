import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChangeResult } from "@/lib/changes";
import type { MoveResult } from "@/lib/moves";

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/session", () => ({ verifySession: async () => ({ id: "u1", timeZone: "UTC" }) }));
vi.mock("@/lib/checkins", () => ({}));

const tryChange = vi.fn<(...args: unknown[]) => ChangeResult>();
const tryMove = vi.fn<(...args: unknown[]) => MoveResult>();
vi.mock("@/lib/changes", () => ({ tryChange: (...args: unknown[]) => tryChange(...args) }));
vi.mock("@/lib/moves", () => ({ tryMove: (...args: unknown[]) => tryMove(...args) }));

const { saveRunFor } = await import("./actions");

const DAY = "2026-11-03";
const TO = "2026-11-05";

function save(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return saveRunFor(DAY, DAY, undefined, form);
}

beforeEach(() => {
  tryChange.mockReset().mockReturnValue({ warnings: [] });
  tryMove.mockReset().mockReturnValue({ warnings: [] });
});

describe("saveRunFor", () => {
  it("saves the length alone, and hands back what the rules say about it", async () => {
    tryChange.mockReturnValue({ warnings: ["Long for this week."] });
    expect(await save({ distance_m: "9000" })).toEqual({ warnings: ["Long for this week."] });
    expect(tryChange.mock.calls[0].slice(0, 3)).toEqual(["u1", DAY, 9000]);
    expect(tryMove).not.toHaveBeenCalled();
  });

  it("puts the length back to the plan's with reset", async () => {
    await save({ reset: "1" });
    expect(tryChange.mock.calls[0].slice(0, 3)).toEqual(["u1", DAY, undefined]);
  });

  it("moves the run and opens it there", async () => {
    await expect(save({ to: TO })).rejects.toThrow(`REDIRECT /run/${TO}`);
    expect(tryMove).toHaveBeenCalledWith("u1", DAY, TO);
    expect(tryChange).not.toHaveBeenCalled();
  });

  it("doesn't move a run whose new length the safety rules refuse", async () => {
    tryChange.mockReturnValue({ error: "Too long." });
    expect(await save({ distance_m: "30000", to: TO })).toEqual({ error: "Too long." });
    expect(tryMove).not.toHaveBeenCalled();
  });

  it("shows the length's warnings before leaving for the new day", async () => {
    tryChange.mockReturnValue({ warnings: ["Long for this week."] });
    expect(await save({ distance_m: "9000", to: TO })).toEqual({ warnings: ["Long for this week."], movedTo: TO });
  });

  it("says why a run couldn't move", async () => {
    tryMove.mockReturnValue({ error: "The race stays on race day." });
    expect(await save({ to: TO })).toEqual({ error: "The race stays on race day." });
  });
});
