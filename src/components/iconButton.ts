// A link row's focus ring, and with the hover tint for a row on a plain surface.
export const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";
export const ROW_LINK = `hover:bg-bg active:bg-bg ${FOCUS_RING}`;
// The same for a link that sits straight on the page rather than on a surface.
export const OPEN_LINK = `hover:bg-surface active:bg-surface ${FOCUS_RING}`;

// The round 44px icon button in page headers (Settings, Back, Sync), for a <Link> or a <button>.
export const ICON_BUTTON =
  "flex size-11 items-center justify-center rounded-full border border-line bg-surface text-ink active:bg-bg";

// A text field on a card (the base of INPUT and of a textarea).
export const FIELD = "rounded-button border border-line bg-bg px-3.5 text-base text-ink";
// A one-line text field.
export const INPUT = `h-12 ${FIELD}`;

// A borderless accent word that acts (Edit, Done), tinted on hover and press.
export const TEXT_BUTTON = `flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-accent hover:bg-accent-soft active:bg-accent-soft ${FOCUS_RING}`;

// The full-width accent button that finishes a card's form or leads to its next step.
export const PRIMARY_BUTTON =
  "h-12 rounded-button bg-accent text-base font-semibold text-on-accent active:opacity-80 disabled:opacity-50";

// The full-width outlined button for the quieter choice beside a primary one (Disconnect, Cancel).
export const SECONDARY_BUTTON =
  "flex h-12 items-center justify-center rounded-button border border-line text-base font-semibold text-ink active:opacity-70 disabled:opacity-50";
