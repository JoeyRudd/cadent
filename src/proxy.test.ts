import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch as matches } from "next/experimental/testing/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { config, proxy } from "./proxy";

const runs = (url: string) => matches({ config, nextConfig: {}, url });
const signedIn = (path: string) => new NextRequest(`https://box.example${path}`, { headers: { cookie: "better-auth.session_token=made-up" } });

describe("proxy", () => {
  it("leaves the connector's own routes alone", () => {
    const open = ["/mcp", "/oauth/register", "/oauth/token", "/.well-known/oauth-protected-resource", "/.well-known/oauth-authorization-server"];
    for (const path of open) expect(runs(path), path).toBe(false);
  });

  // Funnel puts everything under these prefixes on the internet. An unknown path would render the
  // not-found page, and Next runs any server action (signing in included) posted to a page.
  it("gives nothing but a 404 on any other path the connector makes public", () => {
    for (const path of ["/mcp/x", "/oauth", "/oauth/x", "/oauth/token/x", "/.well-known/x", "/.well-known/oauth-protected-resource/x"]) {
      expect(runs(path), path).toBe(true);
      expect(proxy(signedIn(path))?.status, path).toBe(404);
    }
  });

  it("sends a visitor with no session cookie to sign in, and lets one with it through", () => {
    expect(runs("/week")).toBe(true);
    expect(proxy(new NextRequest("https://box.example/week?a=1"))?.headers.get("location")).toBe("https://box.example/login?next=%2Fweek%3Fa%3D1");
    expect(proxy(signedIn("/week"))).toBeUndefined();
    expect(runs("/login")).toBe(false);
  });

  describe("with Cloudflare Access on", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("leaves a visitor through Cloudflare to verifySession, and asks anyone else for a cookie", () => {
      vi.stubEnv("CADENT_ACCESS_TEAM_DOMAIN", "cadent-test.cloudflareaccess.com");
      vi.stubEnv("CADENT_ACCESS_AUD", "test-audience");
      expect(proxy(new NextRequest("https://box.example/week", { headers: { "cf-ray": "1" } }))).toBeUndefined();
      expect(proxy(new NextRequest("https://box.example/week"))?.status).toBe(307);
      expect(proxy(new NextRequest("https://box.example/mcp/x", { headers: { "cf-ray": "1" } }))?.status).toBe(404);
    });
  });
});
