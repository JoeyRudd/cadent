"use client";

import { useOffline } from "next/offline";
import { useEffect, useState } from "react";

import { needsSignIn } from "@/lib/reach";

/** How often to look again while requests are failing: a phone back online may then find its sign-in has expired. */
const RECHECK_MS = 3000;

// Tells you when the phone can't reach the server, or when its Cloudflare Access sign-in has expired, and
// registers the service worker that shows an offline page if the installed app is opened without a connection.
export function OfflineBanner() {
  const offline = useOffline();

  useEffect(() => {
    navigator.serviceWorker?.register("/sw.js").catch(() => {});
  }, []);

  // Its own component, so each spell of failing requests starts its checks afresh.
  return offline ? <Unreachable /> : null;
}

function Unreachable() {
  const [problem, setProblem] = useState<"offline" | "expired">();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let gone = false;
    const check = async () => {
      const expired = await needsSignIn();
      if (gone) return;
      setProblem(expired ? "expired" : "offline");
      if (!expired) timer = setTimeout(check, RECHECK_MS);
    };
    check();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, []);

  if (!problem) return null;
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
