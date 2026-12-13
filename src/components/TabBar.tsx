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

// Fixed bottom tabs, thumb-reachable on a phone: an icon over a label (labels make icons recognisable),
// and the current tab marked by a filled pill as well as colour. Client-side only to read the current path.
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
  const fromWeek = useSearchParams().get("from") === "week";
  // Nowhere to go before signing in.
  if (pathname === "/login" || pathname === "/signup") return null;
  // A run belongs to the tab it was opened from; Plan check is reached from Week, Last night from Today.
  if (pathname.startsWith("/run/")) return <Tabs active={fromWeek ? "/week" : "/"} />;
  if (pathname === "/night") return <Tabs active="/" />;
  return <Tabs active={pathname === "/check" ? "/week" : pathname} />;
}

function Tabs({ active }: { active?: string }) {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface pb-safe">
      <ul className="mx-auto flex max-w-md px-2">
        {TABS.map((tab) => (
          <li key={tab.href} className="flex-1">
            <Link
              href={tab.href}
              aria-current={active === tab.href ? "page" : undefined}
              className={`flex h-16 flex-col items-center justify-center gap-1 rounded-button active:bg-bg ${FOCUS_RING}`}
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
        className={`flex h-8 w-16 items-center justify-center rounded-full transition-colors ${
          on ? "bg-accent-soft text-accent-ink" : "text-muted"
        }`}
      >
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
      <span className={`text-xs ${on ? "font-semibold text-ink" : "font-medium text-muted"}`}>{label}</span>
    </>
  );
}
