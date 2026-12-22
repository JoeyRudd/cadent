// A link row's focus ring, and with the hover tint for a row on a plain surface.
export const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";
export const ROW_LINK = `hover:bg-bg active:bg-bg ${FOCUS_RING}`;
// The same for a link that sits straight on the page rather than on a surface.
export const OPEN_LINK = `hover:bg-surface active:bg-surface ${FOCUS_RING}`;

// The round 44px icon button that sits on a sheet (Sync).
export const ICON_BUTTON =
  "flex size-11 items-center justify-center rounded-full border border-line bg-surface text-ink active:bg-bg";
// The same without an edge, in a page's top line (Back, previous week).
export const PLAIN_ICON_BUTTON = `flex size-11 shrink-0 items-center justify-center rounded-full text-ink ${OPEN_LINK}`;

// A text field on a card (the base of INPUT and of a textarea).
export const FIELD = "rounded-button border border-line bg-bg px-3.5 text-base text-ink";
// A one-line text field.
export const INPUT = `h-12 ${FIELD}`;

// A borderless accent word that acts (Edit, Done), tinted on hover and press.
export const TEXT_BUTTON = `flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-accent hover:bg-accent-soft active:bg-accent-soft ${FOCUS_RING}`;

// The filled button that finishes a card's form or leads to its next step.
export const PRIMARY_BUTTON =
  "h-13 rounded-full bg-action text-base font-semibold text-on-action active:opacity-80 disabled:opacity-50";

// The full-width outlined button for the quieter choice beside a primary one (Disconnect, Cancel).
export const SECONDARY_BUTTON =
  "flex h-13 items-center justify-center rounded-full border border-line text-base font-semibold text-ink active:opacity-70 disabled:opacity-50";

// The quieter button beside or instead of a primary one where it sits straight on the page, not on a surface.
export const RAISED_BUTTON = `flex h-13 items-center justify-center rounded-full bg-raised px-6 text-base font-semibold text-ink active:opacity-80 ${FOCUS_RING}`;

// A panel over the page: up from the bottom on a phone, centred on a wide screen.
export const DIALOG =
  "mx-auto mt-auto mb-0 w-full max-w-md rounded-t-sheet bg-dialog text-ink transition duration-200 ease-out backdrop:bg-black/50 motion-reduce:transition-none md:my-auto md:rounded-sheet starting:translate-y-8 starting:opacity-0";
