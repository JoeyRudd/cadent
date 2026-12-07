import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

// Stands in for `cadent_sync.py --connect`: same line protocol, no Garmin.
const FAKE_SCRIPT = `
import json, sys
login = json.loads(sys.stdin.readline())
if login["password"] != "right":
    print("bad-login")
    sys.exit(1)
print("mfa", flush=True)
print("connected" if sys.stdin.readline().strip() == "123456" else "bad-login")
`;
vi.mock("node:child_process", async (actual) => {
  const real = await actual<typeof import("node:child_process")>();
  return { ...real, spawn: () => real.spawn("python3", ["-c", FAKE_SCRIPT], { stdio: "pipe" }) };
});

// disconnectGarmin isn't called here: it runs the real script on the real token folder.
const { connectGarmin, garminAccount } = await import("./garmin");

const USER = "user-a";
const dir = mkdtempSync(path.join(tmpdir(), "cadent-garmin-"));
afterAll(() => rmSync(dir, { recursive: true }));

describe("garminAccount", () => {
  it("is undefined until Settings has connected an account, then names it", () => {
    writeFileSync(path.join(dir, "garmin_tokens.json"), "{}"); // a token saved by hand isn't enough
    expect(garminAccount(USER, dir)).toBeUndefined();
    writeFileSync(path.join(dir, "account.json"), JSON.stringify({ name: "Joey Rudd" }));
    expect(garminAccount(USER, dir)).toEqual({ name: "Joey Rudd" });
  });
});

describe("connectGarmin", () => {
  it("asks for the MFA code, then connects", async () => {
    expect(await connectGarmin(USER, { email: "joey@example.com", password: "right" })).toEqual({ step: "mfa" });
    expect(await connectGarmin(USER, { code: "123456" })).toEqual({ connected: true });
  });

  it("reports a wrong password or code", async () => {
    expect((await connectGarmin(USER, { email: "joey@example.com", password: "wrong" })).error).toMatch(/didn't accept/);
    await connectGarmin(USER, { email: "joey@example.com", password: "right" });
    expect((await connectGarmin(USER, { code: "000000" })).error).toMatch(/didn't accept/);
  });

  it("needs a login waiting before it takes a code", async () => {
    expect((await connectGarmin(USER, { code: "123456" })).error).toMatch(/timed out/);
  });

  it("keeps each user's login to themselves", async () => {
    expect(await connectGarmin("user-a", { email: "a@example.com", password: "right" })).toEqual({ step: "mfa" });
    // user-b has no login waiting, so user-a's code isn't theirs to finish.
    expect((await connectGarmin("user-b", { code: "123456" })).error).toMatch(/timed out/);
    expect(await connectGarmin("user-a", { code: "123456" })).toEqual({ connected: true });
  });
});
