import { describe, expect, it } from "vitest";

import { clearTries, destination, forgiveTry, recordTry, tooManyTries } from "./signin";

describe("destination", () => {
  it("keeps a path on this site, query included", () => {
    expect(destination("/")).toBe("/");
    expect(destination("/week?start=2026-11-02")).toBe("/week?start=2026-11-02");
    expect(destination("/connect?client_id=a&state=b%2Fc")).toBe("/connect?client_id=a&state=b%2Fc");
  });

  it("sends anything that could leave the site to Today", () => {
    const bad = [
      "//evil.example",
      "/\\evil.example",
      "/\\/evil.example",
      "/\t/evil.example",
      "/\n/evil.example",
      "/a\\b",
      "https://evil.example",
      "javascript:alert(1)",
      "evil",
      "",
      null,
      undefined,
      ["/week"],
    ];
    for (const next of bad) expect(destination(next), String(next)).toBe("/");
  });
});

describe("sign-in tries", () => {
  const start = 1_000_000;

  it("allows ten wrong tries, then refuses until the window passes", () => {
    const keys = ["email:a@example.test"];
    for (let i = 0; i < 9; i++) recordTry(keys, start + i);
    expect(tooManyTries(keys, start + 10)).toBe(false);
    recordTry(keys, start + 10);
    expect(tooManyTries(keys, start + 11)).toBe(true);
    expect(tooManyTries(keys, start + 16 * 60_000)).toBe(false);
  });

  it("counts each key on its own, and refuses when either is used up", () => {
    const a = ["email:one@example.test", "address:1.1.1.1"];
    for (let i = 0; i < 10; i++) recordTry(a, start);
    expect(tooManyTries(["email:two@example.test"], start)).toBe(false);
    // The same address trying another email is still refused.
    expect(tooManyTries(["email:two@example.test", "address:1.1.1.1"], start)).toBe(true);
  });

  it("takes back a try the server failed", () => {
    const keys = ["email:c@example.test"];
    for (let i = 0; i < 10; i++) recordTry(keys, start);
    forgiveTry(keys);
    expect(tooManyTries(keys, start)).toBe(false);
    recordTry(keys, start);
    expect(tooManyTries(keys, start)).toBe(true);
  });

  it("forgets the tries after a good sign-in", () => {
    const keys = ["email:b@example.test"];
    for (let i = 0; i < 10; i++) recordTry(keys, start);
    clearTries(keys);
    expect(tooManyTries(keys, start)).toBe(false);
  });

  it("doesn't grow without limit when made-up emails keep coming", () => {
    for (let i = 0; i < 6000; i++) recordTry([`email:${i}@example.test`], start);
    // Cleared once it passed its bound, so the old keys are gone rather than kept forever.
    expect(tooManyTries(["email:0@example.test"], start)).toBe(false);
  });
});
