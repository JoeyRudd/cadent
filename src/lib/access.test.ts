import { mkdtempSync, rmSync } from "node:fs";
import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TEAM = "cadent-test.cloudflareaccess.com";
const AUD = "test-audience";
const NOW = new Date("2026-12-29T12:00:00Z");
const seconds = NOW.getTime() / 1000;

const pair = () => generateKeyPairSync("rsa", { modulusLength: 2048 });
const [current, next, stranger] = [pair(), pair(), pair()];
const published = (kid: string, key: typeof current) => ({ ...key.publicKey.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" });

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const claims = (changes: object = {}) => ({
  iss: `https://${TEAM}`, aud: [AUD], email: "runner@example.test", type: "app", sub: "u", iat: seconds - 10, nbf: seconds - 10, exp: seconds + 3600, ...changes,
});
function note(changes: object = {}, { kid = "current", key = current, header = {} }: { kid?: string; key?: typeof current; header?: object } = {}): string {
  const body = `${encode({ alg: "RS256", kid, typ: "JWT", ...header })}.${encode(claims(changes))}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), key.privateKey).toString("base64url")}`;
}
const request = (jwt?: string, more: Record<string, string> = {}) =>
  new Headers({ host: "cadent.example", "cf-ray": "1", ...(jwt === undefined ? {} : { "cf-access-jwt-assertion": jwt }), ...more });

let requestHeaders = new Headers();
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));

const dir = mkdtempSync(path.join(tmpdir(), "cadent-access-"));
let file = 0;
let certs: object[] = [];
const fetchCerts = vi.fn(async (url: string) => {
  expect(url).toBe(`https://${TEAM}/cdn-cgi/access/certs`);
  return Response.json({ keys: certs });
});
let access: typeof import("./access");

beforeEach(async () => {
  // Fresh modules: the known keys and the open database are kept in them.
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubEnv("CADENT_DB", path.join(dir, `${++file}.db`));
  vi.stubEnv("GARMINTOKENS", path.join(dir, "tokens"));
  vi.stubEnv("BETTER_AUTH_SECRET", "a secret only for these tests, long enough");
  vi.stubEnv("CADENT_ACCESS_TEAM_DOMAIN", TEAM);
  vi.stubEnv("CADENT_ACCESS_AUD", AUD);
  vi.stubGlobal("fetch", fetchCerts);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  fetchCerts.mockClear();
  certs = [published("current", current)];
  requestHeaders = new Headers();
  access = await import("./access");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("accessEmail", () => {
  it("reads the email from a valid note", async () => {
    expect(await access.accessEmail(request(note()))).toBe("runner@example.test");
  });

  it.each<[string, () => string | undefined]>([
    ["missing", () => undefined],
    ["empty", () => ""],
    ["malformed", () => "a.b.c"],
    ["JSON null", () => `${Buffer.from("null").toString("base64url")}.${encode(claims())}.x`],
    ["expired", () => note({ exp: seconds - 1 })],
    ["without an expiry", () => note({ exp: undefined })],
    ["not valid yet", () => note({ nbf: seconds + 3600 })],
    ["for another app", () => note({ aud: ["another"] })],
    ["for no app", () => note({ aud: undefined })],
    ["from another team", () => note({ iss: "https://other.cloudflareaccess.com" })],
    ["signed by another key", () => note({}, { key: stranger })],
    ["signed by an unknown key", () => note({}, { kid: "unknown", key: stranger })],
    ["a service token's", () => note({ email: undefined, common_name: "x.access" })],
    ["for an email that lowercases into another", () => note({ email: "\u212aim@example.test" })],
    ["a team session, not an app's", () => note({ type: "org" })],
    ["unsigned (alg none)", () => `${encode({ alg: "none", kid: "current" })}.${encode(claims())}.`],
    ["alg none with a real signature", () => note({}, { header: { alg: "none" } })],
    ["HS256 signed with the public key", () => {
      const body = `${encode({ alg: "HS256", kid: "current" })}.${encode(claims())}`;
      return `${body}.${createHmac("sha256", current.publicKey.export({ type: "spki", format: "pem" })).update(body).digest("base64url")}`;
    }],
    ["changed after signing", () => {
      const parts = note().split(".");
      return `${parts[0]}.${encode(claims({ email: "other@example.test" }))}.${parts[2]}`;
    }],
  ])("refuses a note that is %s", async (_name, jwt) => {
    expect(await access.accessEmail(request(jwt()))).toBeUndefined();
  });

  it("never trusts the plain email header", async () => {
    expect(await access.accessEmail(request(undefined, { "cf-access-authenticated-user-email": "runner@example.test" }))).toBeUndefined();
  });

  it("allows a clock slightly behind Cloudflare's", async () => {
    expect(await access.accessEmail(request(note({ nbf: seconds + 30 })))).toBe("runner@example.test");
  });

  it("lets nobody in when only half set or malformed", async () => {
    for (const [team, aud] of [[TEAM, ""], ["", AUD], ["evil.example", AUD], [`evil.example/${TEAM}`, AUD]]) {
      vi.stubEnv("CADENT_ACCESS_TEAM_DOMAIN", team);
      vi.stubEnv("CADENT_ACCESS_AUD", aud);
      expect(access.throughAccess(request(note()))).toBe(true);
      expect(await access.accessEmail(request(note()))).toBeUndefined();
    }
    expect(fetchCerts).not.toHaveBeenCalled();
  });
});

describe("the team's keys", () => {
  it("are fetched once for many requests", async () => {
    await Promise.all([1, 2, 3].map(() => access.accessEmail(request(note()))));
    await access.accessEmail(request(note()));
    expect(fetchCerts).toHaveBeenCalledTimes(1);
  });

  it("are fetched again for a new key id", async () => {
    await access.accessEmail(request(note()));
    certs = [published("next", next), published("current", current)];
    vi.setSystemTime(NOW.getTime() + 31_000);
    expect(await access.accessEmail(request(note({}, { kid: "next", key: next })))).toBe("runner@example.test");
    expect(fetchCerts).toHaveBeenCalledTimes(2);
  });

  it("aren't fetched for every made-up key id", async () => {
    await access.accessEmail(request(note()));
    vi.setSystemTime(NOW.getTime() + 31_000);
    for (let i = 0; i < 20; i++) await access.accessEmail(request(note({}, { kid: `made-up-${i}`, key: stranger })));
    expect(fetchCerts).toHaveBeenCalledTimes(2);
    expect(await access.accessEmail(request(note()))).toBe("runner@example.test");
  });

  it("stop working within a day of being withdrawn", async () => {
    await access.accessEmail(request(note()));
    certs = [published("next", next)];
    vi.setSystemTime(NOW.getTime() + 25 * 3600_000);
    expect(await access.accessEmail(request(note({ exp: seconds + 30 * 86400 })))).toBeUndefined();
  });

  it("are kept when Cloudflare can't be reached, and nobody gets in without any", async () => {
    fetchCerts.mockRejectedValueOnce(new Error("no network"));
    expect(await access.accessEmail(request(note()))).toBeUndefined();
    vi.setSystemTime(NOW.getTime() + 31_000);
    expect(await access.accessEmail(request(note()))).toBe("runner@example.test");
    vi.setSystemTime(NOW.getTime() + 25 * 3600_000);
    fetchCerts.mockRejectedValueOnce(new Error("no network"));
    expect(await access.accessEmail(request(note({ exp: seconds + 30 * 86400 })))).toBe("runner@example.test");
  });
});

describe("throughAccess", () => {
  it("is only for requests from Cloudflare, and only when configured", () => {
    expect(access.throughAccess(request())).toBe(true);
    expect(access.throughAccess(new Headers({ host: "box.tailnet.example" }))).toBe(false);
    vi.stubEnv("CADENT_ACCESS_TEAM_DOMAIN", "");
    vi.stubEnv("CADENT_ACCESS_AUD", "");
    expect(access.throughAccess(request(note()))).toBe(false);
  });
});

describe("signing out", () => {
  it("goes through this site, then the team's, then back to the start", () => {
    const site = new URL(access.accessLogout(request()), "https://cadent.example");
    expect(site.origin + site.pathname).toBe("https://cadent.example/cdn-cgi/access/logout");
    const team = new URL(site.searchParams.get("returnTo")!);
    expect(team.origin + team.pathname).toBe(`https://${TEAM}/cdn-cgi/access/logout`);
    expect(team.searchParams.get("returnTo")).toBe("https://cadent.example/");
  });
});

describe("the signed-in account", () => {
  const password = "a long enough password";
  /** An account made with a password, and the headers of a browser signed in to it. */
  async function withPassword(email: string) {
    const { auth } = await import("./auth");
    const response = await (await auth()).api.signUpEmail({ body: { name: "Runner", email, password }, asResponse: true });
    const cookie = response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    return { id: ((await response.json()) as { user: { id: string } }).user.id, cookie };
  }
  async function user(headers: Headers) {
    requestHeaders = headers;
    return (await import("./session")).currentUser();
  }

  it("is the existing one with that email, whatever its case", async () => {
    const { id } = await withPassword("runner@example.test");
    expect((await user(request(note({ email: "Runner@Example.TEST" }))))?.id).toBe(id);
  });

  it("is made on the first visit, once, even with sign-ups closed", async () => {
    await withPassword("owner@example.test");
    const jwt = note({ email: "Friend@example.test" });
    const made = await Promise.all([user(request(jwt)), user(request(jwt))]);
    expect(made[0]).toMatchObject({ email: "friend@example.test", name: "Friend" });
    expect(made[1]?.id).toBe(made[0]?.id);
    const { canSignUp } = await import("./auth");
    expect(await canSignUp()).toBe(false);
  });

  it("isn't made for a note that fails", async () => {
    expect(await user(request(note({ exp: seconds - 1 })))).toBeUndefined();
    const { canSignUp } = await import("./auth");
    expect(await canSignUp()).toBe(true);
  });

  it("is Access's when a Cadent session says someone else, and nobody's when the note fails", async () => {
    const { cookie, id } = await withPassword("owner@example.test");
    expect((await user(request(note({ email: "friend@example.test" }), { cookie })))?.email).toBe("friend@example.test");
    expect(await user(request(undefined, { cookie }))).toBeUndefined();
    expect(await user(request("a.b.c", { cookie }))).toBeUndefined();
    // Off Cloudflare the same cookie works as ever.
    expect((await user(new Headers({ cookie })))?.id).toBe(id);
  });

  it("can't be claimed ahead of its owner by an open sign-up", async () => {
    await withPassword("owner@example.test");
    vi.stubEnv("CADENT_SIGNUP", "open");
    const { SIGNUP_CLOSED, auth, canSignUp } = await import("./auth");
    expect(await canSignUp()).toBe(false);
    const body = { name: "Not them", email: "friend@example.test", password };
    await expect((await auth()).api.signUpEmail({ body })).rejects.toThrow(SIGNUP_CLOSED);
  });

  it("goes by the Cadent session alone when Access isn't configured", async () => {
    vi.stubEnv("CADENT_ACCESS_TEAM_DOMAIN", "");
    vi.stubEnv("CADENT_ACCESS_AUD", "");
    const { cookie, id } = await withPassword("owner@example.test");
    expect((await user(request(note({ email: "friend@example.test" }), { cookie })))?.id).toBe(id);
    expect(await user(request(note()))).toBeUndefined();
  });

  it("is the one whose settings are saved, not the cookie's", async () => {
    const { cookie } = await withPassword("owner@example.test");
    const through = request(note({ email: "friend@example.test" }), { cookie });
    await user(through);
    const form = new FormData();
    form.set("units", "mi");
    await (await import("@/app/settings/actions")).savePrefs(form);
    expect((await user(through))?.prefs.units).toBe("mi");
    expect((await user(new Headers({ cookie })))?.prefs.units).toBe("km");
  });

  it("can't be reached with a password through Cloudflare", async () => {
    await withPassword("owner@example.test");
    const { signIn, signUp } = await import("@/app/login/actions");
    const form = new FormData();
    form.set("email", "owner@example.test");
    form.set("password", password);
    requestHeaders = request();
    await expect(signIn({}, form)).rejects.toThrow("redirect /");
    form.set("email", "new@example.test");
    vi.stubEnv("CADENT_SIGNUP", "open");
    await expect(signUp({}, form)).rejects.toThrow("redirect /");
    expect(await user(request(note()))).toBeDefined();
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(process.env.CADENT_DB!);
    expect(db.prepare("SELECT COUNT(*) AS n FROM session").get()).toEqual({ n: 1 });
    expect(db.prepare("SELECT email FROM user ORDER BY email").all().map((r) => r.email)).toEqual(["owner@example.test", "runner@example.test"]);
    db.close();
  });
});
