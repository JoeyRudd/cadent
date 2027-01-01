import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

import { throughAccess } from "@/lib/access";

// Optimistic only: a cookie's presence, never its validity (that needs the database). Pages and server
// actions still call verifySession(). The paths left out must work signed out: the sign-in pages,
// the Claude connector's routes (their own OAuth), and what the phone needs to install the app.
export const config = {
  matcher: ["/((?!login|signup|mcp$|oauth/register$|oauth/token$|\\.well-known/oauth-protected-resource$|\\.well-known/oauth-authorization-server$|_next|sw\\.js|offline\\.html|manifest\\.webmanifest|apple-icon|pwa-icon|icon\\.svg|favicon\\.ico).*)"],
};

/** What Tailscale Funnel puts on the internet for the connector, everything under it included (docs/home-server.md). */
const PUBLIC = /^\/(mcp|oauth|\.well-known)(\/|$)/;

export function proxy(request: NextRequest) {
  // Not one of the connector's routes, or the matcher would have skipped it. The not-found page must not
  // answer here: Next runs any server action posted to a page, so signing in would be open to the internet.
  if (PUBLIC.test(request.nextUrl.pathname)) return new NextResponse(null, { status: 404 });
  // Through Cloudflare Access there is no cookie to look for: verifySession() checks Access's signed note.
  if (throughAccess(request.headers) || getSessionCookie(request)) return;
  // `next` brings them back after signing in, the OAuth parameters of /connect included.
  const login = new URL("/login", request.url);
  login.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}
