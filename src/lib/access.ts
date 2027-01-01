// Signing in through Cloudflare Access. Access checks a person's email against its allowlist, then sends every
// request on with a signed note (a JWT) saying who they are; this checks that note. Server-only.
// Off unless configured. When on, it decides every request that came through Cloudflare, and the password
// login is left for the ones that didn't (Tailscale).

import { createPublicKey, verify, type JsonWebKey, type KeyObject } from "node:crypto";

/** The signed note. Cloudflare sends the email in a plain header too, which proves nothing and is never read. */
const NOTE = "cf-access-jwt-assertion";

/** `invalid` when only half set or malformed: on, but letting nobody in. */
type Config = { team: string; audience: string } | "invalid" | undefined;

function config(): Config {
  const team = process.env.CADENT_ACCESS_TEAM_DOMAIN?.trim().toLowerCase().replace(/^https:\/\//, "").replace(/\/$/, "");
  const audience = process.env.CADENT_ACCESS_AUD?.trim();
  if (!team && !audience) return undefined;
  return team && audience && /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) ? { team, audience } : "invalid";
}

/** Whether Access is set up at all, even wrongly. */
export function accessOn(): boolean {
  return config() !== undefined;
}

/**
 * Whether Access decides who this request is from: it's configured, and the request came through Cloudflare,
 * which marks every request it passes on (`cf-ray` and others) whatever the visitor sent.
 */
export function throughAccess(headers: Headers): boolean {
  return accessOn() && [...headers.keys()].some((name) => name.startsWith("cf-") || name === "cdn-loop");
}

/** The email Access verified for this request, or undefined if its note is missing or fails any check. */
export async function accessEmail(headers: Headers): Promise<string | undefined> {
  const settings = config();
  if (!settings) return undefined;
  try {
    if (settings === "invalid") throw new Error("set both CADENT_ACCESS_TEAM_DOMAIN and CADENT_ACCESS_AUD");
    return await verifiedEmail(headers.get(NOTE), settings);
  } catch (error) {
    console.warn("Refused a Cloudflare Access sign-in:", error instanceof Error ? error.message : error);
    return undefined;
  }
}

/** Where signing out leads: Access forgets this site's cookie, then the team's own, then asks for an email again. */
export function accessLogout(headers: Headers): string {
  const settings = config();
  const logout = "/cdn-cgi/access/logout";
  if (!settings || settings === "invalid") return logout;
  const home = `https://${headers.get("host")}/`;
  const team = `https://${settings.team}${logout}?returnTo=${encodeURIComponent(home)}`;
  return `${logout}?returnTo=${encodeURIComponent(team)}`;
}

/** How far this machine's clock may be behind Cloudflare's (a virtual machine's drifts after sleep). */
const CLOCK_SKEW_S = 60;

async function verifiedEmail(note: string | null, { team, audience }: { team: string; audience: string }): Promise<string> {
  if (!note) throw new Error("no signed note");
  const parts = note.split(".");
  if (parts.length !== 3) throw new Error("malformed note");
  const [header, claims] = parts.slice(0, 2).map(decode);
  // Only RS256, whatever the note asks for: `none` or a shared-secret algorithm would let anyone sign one.
  if (header.alg !== "RS256" || header.crit !== undefined || typeof header.kid !== "string") throw new Error("unexpected signature type");
  const key = await signingKey(team, header.kid);
  if (!key) throw new Error("unknown signing key");
  if (!verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], "base64url"))) {
    throw new Error("bad signature");
  }

  const now = Date.now() / 1000;
  if (claims.iss !== `https://${team}`) throw new Error("wrong issuer");
  if (![claims.aud].flat().includes(audience)) throw new Error("wrong audience");
  if (typeof claims.exp !== "number" || claims.exp <= now) throw new Error("expired");
  if (claims.nbf !== undefined && !(typeof claims.nbf === "number" && claims.nbf <= now + CLOCK_SKEW_S)) throw new Error("not valid yet");
  // A person signed in to this app: a service token has no email.
  if (claims.type !== "app" || typeof claims.email !== "string") throw new Error("not a person");
  // Plain letters only: lowercasing others can turn one address into another (the Kelvin sign becomes a k).
  if (!/^[!-~]+@[!-~]+$/.test(claims.email)) throw new Error("unusable email");
  return claims.email;
}

function decode(part: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(part, "base64url").toString());
  } catch {
    // JSON.parse's own message would put what's in the note in the log.
  }
  if (typeof value !== "object" || value === null) throw new Error("malformed note");
  return value as Record<string, unknown>;
}

// The team's published keys. Cloudflare changes them every six weeks, so an unknown key id means looking again,
// but not more than this often: made-up key ids must not turn into a stream of requests.
const REFETCH_MS = 30_000;
/** Looked at again this often regardless, so a key Cloudflare has withdrawn stops working. */
const KEYS_MAX_AGE_MS = 24 * 60 * 60_000;

let keys = new Map<string, KeyObject>();
let fetchedAt = -Infinity;
let triedAt = -Infinity;
let fetching: Promise<void> | undefined;

async function signingKey(team: string, kid: string): Promise<KeyObject | undefined> {
  if (!keys.has(kid) || Date.now() - fetchedAt > KEYS_MAX_AGE_MS) {
    if (!fetching && Date.now() - triedAt >= REFETCH_MS) {
      triedAt = Date.now();
      fetching = fetchKeys(team).finally(() => (fetching = undefined));
    }
    await fetching;
  }
  return keys.get(kid);
}

/** Replaces the known keys, or keeps them if Cloudflare can't be reached. */
async function fetchKeys(team: string): Promise<void> {
  try {
    const response = await fetch(`https://${team}/cdn-cgi/access/certs`, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const body = (await response.json()) as { keys: (JsonWebKey & { kid: string })[] };
    const found = body.keys.filter((jwk) => jwk.kty === "RSA").map((jwk) => [jwk.kid, createPublicKey({ key: jwk, format: "jwk" })] as const);
    if (found.length === 0) throw new Error("no keys");
    keys = new Map(found);
    fetchedAt = Date.now();
  } catch (error) {
    console.error("Couldn't fetch Cloudflare Access's keys", error);
  }
}
