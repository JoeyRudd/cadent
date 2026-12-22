"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { FOCUS_RING } from "@/components/iconButton";

// Each icon is an outline on a 24px grid, drawn in the label's colour: a sun, a calendar page, two sliders.
const TABS = [
  {
    href: "/",
    label: "Today",
    icon: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </>
    ),
  },
  {
    href: "/week",
    label: "Week",
    icon: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M8 3v4M16 3v4M3 10h18M8 14h2M14 14h2M8 17h2" />
      </>
    ),
  },
  {
    href: "/settings",
    label: "Settings",
    icon: (
      <>
        <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
        <circle cx="15" cy="7" r="2" />
        <circle cx="9" cy="17" r="2" />
      </>
    ),
  },
];

// Bottom tabs floating over the page as one rounded bar, clear of the screen edge and the home indicator,
// thumb-reachable on a phone: an icon over a label (labels make icons recognisable), and the current tab
// marked by a filled pill as well as colour. The page shows faintly through it, so you keep your place.
// Client-side only to read the current path.
// The path isn't known while prerendering a route like /run/[date], so the bar renders without
// a highlighted tab until it streams in.
export function TabBar() {
  return (
    <Suspense fallback={<Tabs />}>
      <ActiveTabs />
    </Suspense>
  );
}

function ActiveTabs() {
  const pathname = usePathname();
  const from = useSearchParams().get("from");
  // Nowhere to go before signing in.
  if (pathname === "/login" || pathname === "/signup") return null;
  // A run belongs to the tab it was opened from; Plan check is reached from Week or Settings, Last night from Today.
  if (pathname.startsWith("/run/")) return <Tabs active={from === "week" ? "/week" : "/"} />;
  if (pathname === "/night") return <Tabs active="/" />;
  if (pathname === "/check") return <Tabs active={from === "settings" ? "/settings" : "/week"} />;
  return <Tabs active={pathname} />;
}

function Tabs({ active }: { active?: string }) {
  return (
    <nav aria-label="Main" className="pointer-events-none fixed inset-x-0 bottom-0 z-10 px-4 pb-safe">
      <ul className="pointer-events-auto mx-auto mb-2 flex max-w-xs gap-1 rounded-full border border-line bg-surface/90 p-1.5 shadow-lg backdrop-blur-md">
        {TABS.map((tab) => (
          <li key={tab.href} className="flex-1">
            <Link
              href={tab.href}
              aria-current={active === tab.href ? "page" : undefined}
              className={`group relative isolate flex h-14 flex-col items-center justify-center gap-0.5 rounded-full ${FOCUS_RING}`}
            >
              <Tab active={active === tab.href} label={tab.label} icon={tab.icon} />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// Reads the link's pending state, so the tapped tab lights up before the page arrives.
function Tab({ active, label, icon }: { active: boolean; label: string; icon: ReactNode }) {
  const { pending } = useLinkStatus();
  const on = active || pending;
  return (
    <>
      <span
        className={`absolute inset-0 -z-10 rounded-full transition-colors group-active:bg-bg ${on ? "bg-accent-soft" : ""}`}
        aria-hidden="true"
      />
      <span className={`flex items-center justify-center ${on ? "text-accent-ink" : "text-muted"}`}>
        <svg
          aria-hidden="true"
          className="size-6"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={on ? 2.2 : 1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {icon}
        </svg>
      </span>
      <span className={`text-xs ${on ? "font-semibold text-accent-ink" : "font-medium text-muted"}`}>{label}</span>
    </>
  );
}
