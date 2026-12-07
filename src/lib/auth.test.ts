import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { SIGNUP_CLOSED, auth, canSignUp, signupAllowed } from "./auth";
import { checkInOn } from "./checkins";
import { shippedPlan } from "./plan";
import { getPlan } from "./plans";

const dir = mkdtempSync(path.join(tmpdir(), "cadent-auth-"));
beforeAll(() => {
  vi.stubEnv("CADENT_DB", path.join(dir, "cadent.db"));
  // A database from before accounts, with one person's check-in in it.
  const db = new DatabaseSync(path.join(dir, "cadent.db"));
  db.exec(`CREATE TABLE checkins (date TEXT PRIMARY KEY, effort INTEGER NOT NULL, pain INTEGER NOT NULL, saved_at TEXT NOT NULL);
    INSERT INTO checkins VALUES ('2026-10-27', 4, 0, '2026-10-27T10:00:00Z')`);
  db.close();
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const account = (n: number) => ({ name: `Runner ${n}`, email: `runner${n}@example.test`, password: "a long enough password" });

describe("signupAllowed", () => {
  it("lets the first person in, then closes", () => {
    expect(signupAllowed(0, undefined)).toBe(true);
    expect(signupAllowed(1, undefined)).toBe(false);
    expect(signupAllowed(1, "")).toBe(false);
  });

  it("stays open only when told to", () => {
    expect(signupAllowed(5, "open")).toBe(true);
    expect(signupAllowed(5, "closed")).toBe(false);
  });
});

describe("accounts", () => {
  it("creates the first account and signs in with its password", async () => {
    expect(await canSignUp()).toBe(true);
    const api = (await auth()).api;
    const first = await api.signUpEmail({ body: account(1) });
    expect(await canSignUp()).toBe(false);
    // The first account adopts what was here before accounts.
    expect(checkInOn(first.user.id, "2026-10-27")).toEqual({ date: "2026-10-27", effort: 4, pain: false });
    expect(getPlan(first.user.id)?.name).toBe(shippedPlan.name);

    const ok = await api.signInEmail({ body: { email: account(1).email, password: account(1).password }, asResponse: true });
    expect(ok.status).toBe(200);
    const bad = await api.signInEmail({ body: { email: account(1).email, password: "not the password" }, asResponse: true });
    expect(bad.status).toBe(401);
  });

  it("refuses a second account while sign-ups are closed", async () => {
    const api = (await auth()).api;
    await expect(api.signUpEmail({ body: account(2) })).rejects.toThrow(SIGNUP_CLOSED);
  });

  it("accepts more accounts once CADENT_SIGNUP=open", async () => {
    vi.stubEnv("CADENT_SIGNUP", "open");
    try {
      const api = (await auth()).api;
      const third = await api.signUpEmail({ body: account(3) });
      expect(await canSignUp()).toBe(true);
      // A later account starts empty.
      expect(checkInOn(third.user.id, "2026-10-27")).toBeUndefined();
      expect(getPlan(third.user.id)).toBeUndefined();
    } finally {
      vi.stubEnv("CADENT_SIGNUP", "");
    }
  });
});
