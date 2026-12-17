import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

// Optimistic only: a cookie's presence, never its validity (that needs the database). Pages and server
// actions still call verifySession(). The paths left out must work signed out: the sign-in pages,
// Better Auth's own routes, the Claude connector (its own OAuth), and what the phone needs to install the app.
export const config = {
  matcher: ["/((?!login|signup|api/auth|mcp|oauth|\\.well-known|_next|sw\\.js|offline\\.html|manifest\\.webmanifest|apple-icon|pwa-icon|icon\\.svg|favicon\\.ico).*)"],
};

export function proxy(request: NextRequest) {
  if (getSessionCookie(request)) return;
  // `next` brings them back after signing in, the OAuth parameters of /connect included.
  const login = new URL("/login", request.url);
  login.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}
