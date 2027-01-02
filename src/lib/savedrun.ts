// What the run editor last saved, for the run's page to say once it's back there. In the browser only.

export type Saved = { date: string; message: string; warnings: string[]; undo: boolean };

/** How long it stays when there's nothing to read but "Run saved". */
const SHOWN_MS = 10_000;

let saved: Saved | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export function keepSaved(next: Saved | undefined): void {
  saved = next;
  clearTimeout(timer);
  if (next && next.warnings.length === 0) timer = setTimeout(() => keepSaved(undefined), SHOWN_MS);
  listeners.forEach((listener) => listener());
}

/** For useSyncExternalStore. */
export const lastSaved = () => saved;
export function onSaved(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
