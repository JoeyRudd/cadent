// Why requests to the server are failing. Browser-only.

/**
 * Whether the phone can reach the server's address but has to sign in to Cloudflare Access again. Once that
 * sign-in expires Access redirects every request to its own site, which the browser blocks for a page's
 * background requests, so to Next it looks the same as having no connection. `/offline.html` never redirects
 * by itself, so a redirect (or Access's 401) means signing in.
 */
export async function needsSignIn(): Promise<boolean> {
  try {
    const response = await fetch("/offline.html", { method: "HEAD", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(5000) });
    return response.type === "opaqueredirect" || response.status === 401;
  } catch {
    return false;
  }
}
