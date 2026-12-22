import { describe, expect, it } from "vitest";

import { readingAt, rhrNote, sleepNote, smooth, stageTimes } from "./night";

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

describe("smooth", () => {
  it("averages the readings around each one, and leaves a lone one alone", () => {
    expect(smooth([[0, 40], [300, 60], [600, 80], [5000, 50]], 600)).toEqual([[0, 50], [300, 60], [600, 70], [5000, 50]]);
  });
});

describe("notes against the usual", () => {
  it("stay quiet for an ordinary night", () => {
    expect(sleepNote(25000, 26000)).toBeUndefined();
    expect(sleepNote(null, 26000)).toBeUndefined();
    expect(rhrNote(54, 50)).toBeUndefined();
  });

  it("say how far off a short night or a raised heart rate was", () => {
    expect(sleepNote(18900, 25800)).toEqual({ label: "1:55 short", good: false });
    expect(sleepNote(28200, 25800)).toEqual({ label: "0:40 more", good: true });
    expect(rhrNote(57, 49)).toEqual({ label: "+8 bpm", good: false });
  });
});
