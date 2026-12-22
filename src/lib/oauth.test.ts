import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { checkAuthorize, claudeConnected, exchange, issueCode, registerClient, revokeAll, validToken, type Tokens } from "./oauth";

const USER = "user-a";
const dir = mkdtempSync(path.join(tmpdir(), "cadent-oauth-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const URLS = { issuer: "https://box.ts.net:8443", mcp: "https://box.ts.net:8443/mcp", authorize: "https://box.ts.net/connect" };
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "a-verifier-that-is-long-enough-for-pkce-0123456789";
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");

let n = 0;
const fresh = () => path.join(dir, `${n++}.db`);

function register(file: string) {
  const client = registerClient({ client_name: "Claude", redirect_uris: [CALLBACK] }, file);
  if ("error" in client) throw new Error(client.error);
  return client;
}

function request(client_id: string) {
  return {
    response_type: "code",
    client_id,
    redirect_uri: CALLBACK,
    code_challenge: CHALLENGE,
    code_challenge_method: "S256",
    resource: URLS.mcp,
    state: "xyz",
  };
}

const form = (fields: Record<string, string>) => new URLSearchParams(fields);

describe("registerClient", () => {
  it("only accepts Claude's callbacks", () => {
    const file = fresh();
    expect(registerClient({ redirect_uris: ["https://evil.example/cb"] }, file)).toMatchObject({ error: "invalid_redirect_uri" });
    expect(registerClient({ redirect_uris: [CALLBACK, "https://evil.example/cb"] }, file)).toMatchObject({ error: "invalid_redirect_uri" });
    expect(registerClient({}, file)).toMatchObject({ error: "invalid_redirect_uri" });
    expect(register(file).redirect_uris).toEqual([CALLBACK]);
  });

  it("accepts a localhost callback in development only", () => {
    const file = fresh();
    const local = { redirect_uris: ["http://localhost:54321/callback"] };
    expect(registerClient(local, file, false)).toMatchObject({ error: "invalid_redirect_uri" });
    expect(registerClient(local, file, true)).toHaveProperty("client_id");
    expect(registerClient({ redirect_uris: ["http://localhost.evil.example/cb"] }, file, true)).toMatchObject({ error: "invalid_redirect_uri" });
  });

  it("makes room for a new client by dropping the oldest unused one, never a connected one", () => {
    const file = fresh();
    const connected = register(file).client_id;
    const code = issueCode(USER, request(connected), file);
    exchange(form({ grant_type: "authorization_code", code, code_verifier: VERIFIER, client_id: connected, redirect_uri: CALLBACK }), URLS, file);
    const oldest = register(file).client_id;
    for (let i = 0; i < 18; i++) register(file);
    const newest = register(file).client_id;
    expect(checkAuthorize(request(oldest), URLS, file)).toHaveProperty("error");
    expect(checkAuthorize(request(connected), URLS, file)).toHaveProperty("client");
    expect(checkAuthorize(request(newest), URLS, file)).toHaveProperty("client");
  });
});

describe("checkAuthorize", () => {
  it("passes Claude's request and refuses a changed one", () => {
    const file = fresh();
    const { client_id } = register(file);
    expect(checkAuthorize(request(client_id), URLS, file)).toHaveProperty("client");
    expect(checkAuthorize({ ...request(client_id), client_id: "nope" }, URLS, file)).toHaveProperty("error");
    expect(checkAuthorize({ ...request(client_id), redirect_uri: "https://claude.com/api/mcp/auth_callback" }, URLS, file)).toHaveProperty("error");
    expect(checkAuthorize({ ...request(client_id), code_challenge_method: "plain" }, URLS, file)).toHaveProperty("error");
    expect(checkAuthorize({ ...request(client_id), resource: "https://other.example/mcp" }, URLS, file)).toHaveProperty("error");
  });
});

describe("exchange", () => {
  function tokens(file: string) {
    const { client_id } = register(file);
    const code = issueCode(USER, request(client_id), file);
    const result = exchange(
      form({ grant_type: "authorization_code", code, code_verifier: VERIFIER, client_id, redirect_uri: CALLBACK, resource: URLS.mcp }),
      URLS,
      file,
    );
    return { client_id, code, result: result as Tokens };
  }

  it("trades a code and its verifier for a working access token", () => {
    const file = fresh();
    const { result } = tokens(file);
    expect(result.token_type).toBe("Bearer");
    expect(validToken(`Bearer ${result.access_token}`, file)).toBe(USER);
    expect(validToken(`Bearer ${result.refresh_token}`, file)).toBeUndefined();
    expect(validToken("Bearer wrong", file)).toBeUndefined();
    expect(validToken(null, file)).toBeUndefined();
    expect(claudeConnected(USER, file)).toBe(true);
    expect(claudeConnected("user-b", file)).toBe(false);
  });

  it("spends a code on its first try, right or wrong", () => {
    const file = fresh();
    const { client_id } = register(file);
    const code = issueCode(USER, request(client_id), file);
    const base = { grant_type: "authorization_code", code, client_id, redirect_uri: CALLBACK };
    expect(exchange(form({ ...base, code_verifier: "wrong" }), URLS, file)).toMatchObject({ error: "invalid_grant" });
    expect(exchange(form({ ...base, code_verifier: VERIFIER }), URLS, file)).toMatchObject({ error: "invalid_grant" });
  });

  it("refuses a code sent with another client or callback", () => {
    const file = fresh();
    const { client_id } = register(file);
    const other = register(file).client_id;
    const code = issueCode(USER, request(client_id), file);
    expect(
      exchange(form({ grant_type: "authorization_code", code, code_verifier: VERIFIER, client_id: other, redirect_uri: CALLBACK }), URLS, file),
    ).toMatchObject({ error: "invalid_grant" });
  });

  it("rotates refresh tokens, so each works once", () => {
    const file = fresh();
    const { client_id, result } = tokens(file);
    const refresh = form({ grant_type: "refresh_token", refresh_token: result.refresh_token, client_id });
    const next = exchange(refresh, URLS, file) as Tokens;
    expect(validToken(`Bearer ${next.access_token}`, file)).toBe(USER);
    expect(exchange(refresh, URLS, file)).toMatchObject({ error: "invalid_grant" });
  });

  const refreshWith = (refresh_token: string, client_id: string, file: string) =>
    exchange(form({ grant_type: "refresh_token", refresh_token, client_id }), URLS, file);

  it("signs the connection out when a used refresh token comes back, whoever used it first", () => {
    const file = fresh();
    const other = tokens(file);
    const { client_id, result } = tokens(file);
    const thief = refreshWith(result.refresh_token, client_id, file) as Tokens;
    expect(refreshWith(result.refresh_token, client_id, file)).toMatchObject({ error: "invalid_grant" });
    expect(validToken(`Bearer ${thief.access_token}`, file)).toBeUndefined();
    expect(refreshWith(thief.refresh_token, client_id, file)).toMatchObject({ error: "invalid_grant" });
    // The user's other connection isn't part of it.
    expect(validToken(`Bearer ${other.result.access_token}`, file)).toBe(USER);
  });

  it("spots a used token from several refreshes back", () => {
    const file = fresh();
    const { client_id, result } = tokens(file);
    const second = refreshWith(result.refresh_token, client_id, file) as Tokens;
    const third = refreshWith(second.refresh_token, client_id, file) as Tokens;
    refreshWith(result.refresh_token, client_id, file);
    expect(validToken(`Bearer ${third.access_token}`, file)).toBeUndefined();
  });

  it("doesn't let a token from before a sign-out end the connection approved after it", () => {
    const file = fresh();
    const { client_id, result } = tokens(file);
    refreshWith(result.refresh_token, client_id, file);
    revokeAll(USER, file);
    const code = issueCode(USER, request(client_id), file);
    const again = exchange(
      form({ grant_type: "authorization_code", code, code_verifier: VERIFIER, client_id, redirect_uri: CALLBACK }),
      URLS,
      file,
    ) as Tokens;
    refreshWith(result.refresh_token, client_id, file);
    expect(validToken(`Bearer ${again.access_token}`, file)).toBe(USER);
  });

  it("replaces a client's old connection when it's approved again", () => {
    const file = fresh();
    const { client_id, result } = tokens(file);
    const old = refreshWith(result.refresh_token, client_id, file) as Tokens;
    const code = issueCode(USER, request(client_id), file);
    const again = exchange(
      form({ grant_type: "authorization_code", code, code_verifier: VERIFIER, client_id, redirect_uri: CALLBACK }),
      URLS,
      file,
    ) as Tokens;
    expect(validToken(`Bearer ${old.access_token}`, file)).toBeUndefined();
    // Used before the new approval, so it says nothing about the new connection.
    refreshWith(result.refresh_token, client_id, file);
    expect(validToken(`Bearer ${again.access_token}`, file)).toBe(USER);
  });

  it("refuses tokens for another resource", () => {
    const file = fresh();
    expect(exchange(form({ grant_type: "refresh_token", resource: "https://other.example/mcp" }), URLS, file)).toMatchObject({
      error: "invalid_target",
    });
  });

  it("signs Claude out with revokeAll", () => {
    const file = fresh();
    const { result } = tokens(file);
    revokeAll(USER, file);
    expect(validToken(`Bearer ${result.access_token}`, file)).toBeUndefined();
    expect(claudeConnected(USER, file)).toBe(false);
  });

  it("leaves a client someone else is still approving when one signs Claude out", () => {
    const file = fresh();
    tokens(file);
    const pending = register(file).client_id; // registered, no code or token yet
    revokeAll(USER, file);
    expect(checkAuthorize(request(pending), URLS, file)).toHaveProperty("client");
  });

  it("leaves another user's connection alone when one signs Claude out", () => {
    const file = fresh();
    const mine = tokens(file);
    const { client_id } = register(file);
    const code = issueCode("user-b", request(client_id), file);
    const theirs = exchange(
      form({ grant_type: "authorization_code", code, code_verifier: VERIFIER, client_id, redirect_uri: CALLBACK }),
      URLS,
      file,
    ) as Tokens;
    expect(validToken(`Bearer ${theirs.access_token}`, file)).toBe("user-b");
    revokeAll(USER, file);
    expect(validToken(`Bearer ${mine.result.access_token}`, file)).toBeUndefined();
    expect(validToken(`Bearer ${theirs.access_token}`, file)).toBe("user-b");
    expect(claudeConnected("user-b", file)).toBe(true);
  });
});
