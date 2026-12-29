import { afterEach, describe, expect, it, vi } from "vitest";

import { needsSignIn } from "./reach";

afterEach(() => vi.unstubAllGlobals());

describe("needsSignIn", () => {
  const answer = (fetch: () => Promise<unknown>) => vi.stubGlobal("fetch", vi.fn(fetch));

  it("is a redirect or a 401 from Access", async () => {
    answer(async () => ({ type: "opaqueredirect", status: 0 }));
    expect(await needsSignIn()).toBe(true);
    answer(async () => ({ type: "basic", status: 401 }));
    expect(await needsSignIn()).toBe(true);
  });

  it("isn't having no connection, or a server that answers", async () => {
    answer(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await needsSignIn()).toBe(false);
    answer(async () => ({ type: "basic", status: 200 }));
    expect(await needsSignIn()).toBe(false);
  });
});
