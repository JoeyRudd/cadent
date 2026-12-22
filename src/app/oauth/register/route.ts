// RFC 7591 client registration, for Claude's connector only (lib/oauth.ts).

import { readBody } from "@/lib/body";
import { connectorUrls, registerClient } from "@/lib/oauth";

/** A registration is a name and a callback or two. */
const MAX_BYTES = 16_000;

export async function POST(request: Request) {
  if (!connectorUrls()) return new Response(null, { status: 404 });
  const text = await readBody(request, MAX_BYTES);
  if (text === undefined) return new Response(null, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    // Left undefined, which registerClient refuses.
  }
  const result = registerClient(body);
  if ("error" in result) return Response.json(result, { status: 400 });
  return Response.json(
    {
      client_id: result.client_id,
      client_id_issued_at: result.client_id_issued_at,
      client_name: result.name,
      redirect_uris: result.redirect_uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    { status: 201 },
  );
}
