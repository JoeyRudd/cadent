// Claude's connector endpoint (lib/mcp.ts). Reached from the internet through Tailscale Funnel, so
// every request needs an access token from lib/oauth.ts.

import { timeZoneOf } from "@/lib/auth";
import { readBody } from "@/lib/body";
import { handle } from "@/lib/mcp";
import { connectorUrls, validToken } from "@/lib/oauth";
import { localDate } from "@/lib/plan";

/** Room for import_plan's biggest file (MAX_PLAN_CHARS), escaped inside JSON. */
const MAX_BYTES = 4_000_000;

export async function POST(request: Request) {
  const urls = connectorUrls();
  if (!urls) return new Response(null, { status: 404 });
  const userId = validToken(request.headers.get("authorization"));
  if (!userId) {
    return new Response(null, {
      status: 401,
      headers: { "WWW-Authenticate": `Bearer resource_metadata="${urls.issuer}/.well-known/oauth-protected-resource"` },
    });
  }
  const text = await readBody(request, MAX_BYTES);
  if (text === undefined) return new Response(null, { status: 413 });
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "That isn't JSON." } }, { status: 400 });
  }
  if (typeof message !== "object" || message === null || Array.isArray(message)) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Send one JSON-RPC message." } }, { status: 400 });
  }
  const reply = handle(message, localDate(new Date(), await timeZoneOf(userId)), userId);
  return reply ? Response.json(reply) : new Response(null, { status: 202 });
}

/** Stateless: no stream for the server to send on, which the transport allows with a 405. */
export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
