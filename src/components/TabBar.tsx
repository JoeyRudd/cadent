"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useLayoutEffect, useRef, type ReactNode } from "react";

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

// Bottom tabs along the screen edge in the same colour as a page's sheet, so the two read as one surface:
// an icon over a label (labels make icons recognisable), the current tab in the accent, heavier.
// Client-side only to read the current path and keep each tab's place.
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
  const params = useSearchParams();
  const from = params.get("from");
  const onTab = useTabScroll(pathname, params.toString());
  // Nowhere to go before signing in: only the bar's colour, so the sheet runs to the bottom of the screen.
  if (pathname === "/login" || pathname === "/signup") {
    return (
      <div aria-hidden="true" className="fixed inset-x-0 bottom-0 bg-surface pb-safe">
        <div className="h-20" />
      </div>
    );
  }
  // A run belongs to the tab it was opened from; Plan check and the plan editor are reached from Week or Settings, Last night from Today, Shoes from Settings.
  if (pathname.startsWith("/run/")) return <Tabs active={from === "week" ? "/week" : "/"} onTab={onTab} />;
  if (pathname === "/shoes") return <Tabs active="/settings" onTab={onTab} />;
  if (pathname === "/night") return <Tabs active="/" onTab={onTab} />;
  if (pathname === "/check" || pathname.startsWith("/plan")) return <Tabs active={from === "settings" ? "/settings" : "/week"} onTab={onTab} />;
  return <Tabs active={pathname} onTab={onTab} />;
}

/**
 * Keeps each tab's place, like an app: a tab opens where it was left, and tapping the one you're on goes
 * to its top. Next would start every link at the top, so the tabs' links turn that off (`scroll={false}`).
 * Returns what to call when a tab is tapped.
 */
function useTabScroll(pathname: string, query: string): (href: string) => void {
  const url = query ? `${pathname}?${query}` : pathname;
  const places = useRef(new Map<string, number>());
  const tapped = useRef<string>(undefined);
  // Whether the page is still too short to reach its place: where it is until then isn't worth keeping.
  const waiting = useRef(false);

  useLayoutEffect(() => {
    // Going back can scroll before the page changes, when the address is already the next page's.
    const save = () => {
      if (!waiting.current && url === window.location.pathname + window.location.search) places.current.set(url, window.scrollY);
    };
    window.addEventListener("scroll", save, { passive: true });
    return () => window.removeEventListener("scroll", save);
  }, [url]);

  // Before the new page is painted, so it never shows at the wrong place first.
  useLayoutEffect(() => {
    const restore = tapped.current === url;
    tapped.current = undefined;
    if (!restore) {
      places.current.set(url, window.scrollY);
      return;
    }
    return scrollToPlace(places.current.get(url) ?? 0, (still) => (waiting.current = still));
  }, [url]);

  return (href) => {
    if (href === pathname) {
      places.current.delete(href);
      window.scrollTo(0, 0);
    }
    tapped.current = href;
  };
}

/**
 * Scrolls to `top`. A page still loading is too short for that, so it keeps trying as the page grows, until
 * the runner touches it; `setWaiting` hears when that starts and ends. Returns what stops it early.
 */
function scrollToPlace(top: number, setWaiting: (waiting: boolean) => void): (() => void) | undefined {
  const arrived = () => {
    window.scrollTo(0, top);
    return window.scrollY >= top - 1;
  };
  if (arrived()) return;
  setWaiting(true);
  const touches = ["pointerdown", "wheel", "keydown"];
  const stop = () => {
    setWaiting(false);
    growing.disconnect();
    touches.forEach((touch) => window.removeEventListener(touch, stop));
  };
  const growing = new ResizeObserver(() => arrived() && stop());
  growing.observe(document.body);
  touches.forEach((touch) => window.addEventListener(touch, stop, { passive: true }));
  return stop;
}

function Tabs({ active, onTab }: { active?: string; onTab?: (href: string) => void }) {
  return (
    <nav aria-label="Main" className="stays-put fixed inset-x-0 bottom-0 z-10 bg-surface pb-safe">
      <ul className="mx-auto flex h-20 max-w-md items-center px-4">
        {TABS.map((tab) => (
          <li key={tab.href} className="flex-1">
            <Link
              href={tab.href}
              scroll={false}
              onNavigate={() => onTab?.(tab.href)}
              aria-current={active === tab.href ? "page" : undefined}
              className={`flex h-14 flex-col items-center justify-center gap-0.5 rounded-card active:opacity-70 ${FOCUS_RING}`}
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
      <span className={`flex items-center justify-center ${on ? "text-accent" : "text-muted"}`}>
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
      <span className={`text-xs ${on ? "font-semibold text-accent" : "font-medium text-muted"}`}>{label}</span>
    </>
  );
}
