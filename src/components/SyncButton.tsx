"use client";

import { startTransition, useActionState, useEffect, useEffectEvent, useState } from "react";

import { syncNow } from "@/app/actions";
import { ICON_BUTTON } from "@/components/iconButton";

// How far a finger pulls Today down before letting go syncs.
const PULL_PX = 110;
// How long a failed pull says why at the top of the screen, before it says so beside the button.
const NOTICE_MS = 6000;

const NOTICE = "z-10 rounded-card bg-off-plan-soft p-3 text-sm text-off-plan";

// Round icon button at the foot of Today: pull from Garmin now instead of waiting for the hourly sync.
// Pulling the page down does the same, with the icon coming down from the top of the screen.
export function SyncButton() {
  const [error, sync, pending] = useActionState(syncNow, undefined);
  // Whether the last sync came from a pull, so it's at the top of the page that it shows how it's going.
  const [atTop, setAtTop] = useState(false);
  const pulled = usePull(() => {
    if (pending) return;
    setAtTop(true);
    startTransition(sync);
  });

  useEffect(() => {
    if (!error || !atTop || pending) return;
    const timer = setTimeout(() => setAtTop(false), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [error, atTop, pending]);

  const down = pending && atTop ? 1 : pulled;

  return (
    <form action={sync} onSubmit={() => setAtTop(false)} className="relative">
      <button
        type="submit"
        aria-label={pending ? "Syncing with Garmin" : "Sync with Garmin"}
        disabled={pending}
        className={ICON_BUTTON}
      >
        <SyncIcon spinning={pending} />
      </button>
      <div
        aria-hidden="true"
        // Follows the finger, then eases back up.
        className={`pointer-events-none fixed inset-x-0 top-0 z-10 flex justify-center pt-4 ${pulled > 0 ? "" : "transition duration-300 motion-reduce:transition-none"}`}
        style={{ opacity: down, translate: `0 ${(down - 1) * 100}%` }}
      >
        <span className={`${ICON_BUTTON} shadow-lg ${down === 1 ? "text-accent" : ""}`} style={{ rotate: `${pulled * 180}deg` }}>
          <SyncIcon spinning={pending} />
        </span>
      </div>
      <p
        role="status"
        className={
          !error || pending ? "sr-only" : atTop ? `fixed inset-x-6 top-4 mx-auto max-w-md ${NOTICE}` : `absolute right-0 bottom-full mb-2 w-56 ${NOTICE}`
        }
      >
        {pending ? "Syncing with Garmin" : error}
      </p>
    </form>
  );
}

/**
 * How far the page is being pulled down past its top, from 0 to 1, where letting go calls `onPull`. It only
 * watches the finger and never stops the scroll, so an iPhone's own bounce at the top still plays.
 */
function usePull(onPull: () => void): number {
  const [pulled, setPulled] = useState(0);
  const release = useEffectEvent(onPull);

  useEffect(() => {
    let start: Touch | undefined;
    let far = 0;
    const show = (share: number) => setPulled((far = share));
    const cancel = () => {
      start = undefined;
      show(0);
    };
    const onStart = (e: TouchEvent) => {
      // Not a pinch, nor a pull that began further down the page, nor one on a sheet over it.
      const alone = e.touches.length === 1 && window.scrollY <= 0 && !document.querySelector("dialog[open]");
      if (alone) start = e.touches[0];
      else cancel();
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const down = e.touches[0].clientY - start.clientY;
      const across = Math.abs(e.touches[0].clientX - start.clientX);
      // Sideways first is a swipe back, and past the top is an ordinary scroll.
      if (window.scrollY > 0 || (far === 0 && across > Math.abs(down))) cancel();
      else show(Math.min(1, Math.max(0, down / PULL_PX)));
    };
    const onEnd = () => {
      if (far === 1) release();
      cancel();
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", cancel);
    return () => {
      cancel();
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", cancel);
    };
  }, []);

  return pulled;
}

function SyncIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={`size-5 ${spinning ? "animate-spin" : ""}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 12a8 8 0 0 1-14.3 4.9M4 12a8 8 0 0 1 14.3-4.9" />
      <path d="M18.5 3v4.2h-4.2M5.5 21v-4.2h4.2" />
    </svg>
  );
}
