// The in-app page before the current one, so a Back button can step back through history (keeping
// scroll position) when that is where it leads. Written by RefreshOnReturn, read by BackLink.

let current: string | undefined;
let previous: string | undefined;

/** The transition type of a link that goes a step deeper: the page it opens slides in over this one (Page, globals.css). */
export const DEEPER = ["nav-forward"];

let arrived: (() => void) | undefined;

/** Resolves once the app shows another page, or after a second if it doesn't. */
export function nextVisit(): Promise<void> {
  return new Promise((resolve) => {
    arrived = resolve;
    setTimeout(resolve, 1000);
  });
}

/** Records that the app is now showing `url` (path and query). */
export function visit(url: string): void {
  if (url === current) return;
  previous = current;
  current = url;
  arrived?.();
}

/** Whether the page before this one is `url`. */
export function cameFrom(url: string): boolean {
  return previous === url;
}
