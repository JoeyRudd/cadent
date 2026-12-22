import { describe, expect, it } from "vitest";

import { readingAt, stageTimes } from "./night";

describe("stageTimes", () => {
  it("adds up every stretch of a stage", () => {
    expect(stageTimes([[0, 60, "light"], [60, 90, "deep"], [90, 190, "light"]])).toEqual({ awake: 0, rem: 0, light: 160, deep: 30 });
  });
});

describe("readingAt", () => {
  it("is the closest reading, but not one across a gap", () => {
    expect(readingAt([[0, 50], [300, 60]], 200)).toEqual([300, 60]);
    expect(readingAt([[0, 50]], 601)).toBeUndefined();
    expect(readingAt([], 0)).toBeUndefined();
  });
});
