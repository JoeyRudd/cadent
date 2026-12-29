import { ViewTransition, type ReactNode } from "react";

import { BackLink } from "@/components/BackLink";
import { Arrow } from "@/components/Chevron";
import { PLAIN_ICON_BUTTON } from "@/components/iconButton";

// Every page's two halves: what matters most straight on the page, and the rest on one sheet that runs
// into the tab bar. A page is a <Page> holding a <Top> and a <Sheet>.
export const PAGE = "flex min-h-page flex-col bg-bg";

/** A page. It slides in over the one that opened it and back out again (globals.css); any other change, like a tab, is at once. */
export function Page({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      default="none"
      enter={{ "nav-forward": "nav-forward on-top", "nav-back": "nav-back", default: "none" }}
      exit={{ "nav-forward": "nav-forward", "nav-back": "nav-back on-top", default: "none" }}
    >
      <main className={PAGE}>{children}</main>
    </ViewTransition>
  );
}

/** The width both halves share, so the sheet's text lines up with what's above it. `narrow` for a page read in one column. */
const column = (narrow?: boolean) => `mx-auto w-full max-w-md px-6 ${narrow ? "md:max-w-xl" : "md:max-w-3xl"}`;

/** The half above the sheet: one line for where you are (after a Back arrow, with `back`; or all your own, with `bar`), then the hero. */
export function Top({
  back,
  title,
  aside,
  bar,
  narrow,
  children,
}: {
  back?: { href: string; label: string };
  title?: ReactNode;
  aside?: ReactNode;
  bar?: ReactNode;
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`${column(narrow)} pt-4 pb-10`}>
      <header className="mb-8 flex min-h-11 items-center gap-1 text-sm">
        {bar ?? (
          <>
            {back && (
              <BackLink {...back} className={`-ml-3 ${PLAIN_ICON_BUTTON}`}>
                <Arrow />
              </BackLink>
            )}
            <p className="flex-1 font-medium">{title}</p>
            {aside && <p className="text-muted">{aside}</p>}
          </>
        )}
      </header>
      {children}
    </div>
  );
}

/** The sheet, its parts apart by space; `className` adds a wide screen's columns. */
export function Sheet({ narrow, className = "", children }: { narrow?: boolean; className?: string; children?: ReactNode }) {
  return (
    <div className="flex-1 rounded-t-sheet bg-surface shadow-sheet">
      <div className={`${column(narrow)} grid grid-cols-1 gap-9 pt-7 pb-6 ${className}`}>{children}</div>
    </div>
  );
}

/** The two halves, empty, while a page that isn't one of the app's own (signing in, connecting Claude) streams in. The rest: Loading.tsx. */
export function PagePlaceholder() {
  return (
    <>
      <div aria-hidden="true" className="h-96" />
      <Sheet />
    </>
  );
}
