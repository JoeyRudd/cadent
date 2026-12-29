"use client";

import { useOffline } from "next/offline";
import { useEffect, useRef, useState } from "react";

import { needsSignIn } from "@/lib/reach";

/** How often to look again while requests are failing: a phone back online may then find its sign-in has expired. */
const RECHECK_MS = 3000;

// Tells you when the phone can't reach the server, or when its Cloudflare Access sign-in has expired, and
// registers the service worker that shows an offline page if the installed app is opened without a connection.
export function OfflineBanner() {
  const offline = useOffline();
  const problem = useProblem(offline);

  useEffect(() => {
    navigator.serviceWorker?.register("/sw.js").catch(() => {});
  }, []);

  if (problem !== "expired" && !(offline && problem)) return null;
  return (
    <p role="status" className="bg-off-plan-soft px-4 py-2 text-center text-sm text-off-plan">
      {problem === "offline" ? (
        <>Offline. Showing what&apos;s already loaded.</>
      ) : (
        <>
          Your sign-in has expired.{" "}
          {/* Only on a tap: a reload by itself could go round and round if signing in fails. */}
          <button type="button" onClick={() => window.location.reload()} className="min-h-11 cursor-pointer font-semibold underline">
            Sign in again
          </button>
        </>
      )}
    </p>
  );
}

/**
 * Why requests are failing, once that's known. It outlives `offline`: Next takes a slow answer as being back
 * online, so with an expired sign-in `offline` keeps flicking on and off, and the banner must not.
 */
function useProblem(offline: boolean): "offline" | "expired" | undefined {
  const [problem, setProblem] = useState<"offline" | "expired">();
  const failing = useRef(false);
  const checking = useRef(false);

  useEffect(() => {
    failing.current = offline;
    if (!offline || checking.current) return;
    checking.current = true;
    const check = async () => {
      const expired = await needsSignIn();
      const found = expired ? "expired" : failing.current ? "offline" : undefined;
      setProblem(found);
      if (found) setTimeout(check, RECHECK_MS);
      else checking.current = false;
    };
    check();
  }, [offline]);

  return problem;
}
