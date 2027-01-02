"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { cameFrom, nextVisit } from "@/lib/navigation";

// A Back link. When the page it leads to is the one you just came from it steps back through
// history, which restores that page's scroll position; otherwise (a direct visit, a shared link)
// it is an ordinary link to `href`. Either way this page slides out.
export function BackLink({ href, label, className, children }: { href: string; label: string; className: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      aria-label={label}
      className={className}
      transitionTypes={["nav-back"]}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !cameFrom(href)) return;
        e.preventDefault();
        // React leaves its page transitions out when going back through history, so this asks the browser for one.
        if (!("ViewTransitionTypeSet" in window)) return router.back();
        const slide = document.startViewTransition({
          update: () => {
            router.back();
            return nextVisit();
          },
          types: ["history-back"],
        });
        // Skipped, by another transition or a hidden page: the page still changes, just at once.
        slide.ready.catch(() => {});
      }}
    >
      {children}
    </Link>
  );
}
