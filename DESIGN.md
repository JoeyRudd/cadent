# Design

Direction **Forest**: data-first, calm and friendly. Tokens live in `src/app/globals.css`;
this file records the rules they encode.

## Principles

- **The number is the hero.** One main figure per screen, large; details quieter beneath it.
- **Calm by default.** Neutrals tinted green in light and plain graphite in dark, generous spacing, few borders. Colour carries meaning only.
- **Two halves, no boxes.** The hero sits straight on the page; everything else stands on one sheet
  below it that runs into the tab bar, grouped by a heading and space. Every page is a `Page` holding a `Top` and a
  `Sheet` (`components/Page.tsx`), with its hero from `components/Hero.tsx`.
- **Results lead once they exist.** Before a run the plan is the big number; after, what was run is,
  with the plan beneath it.
- **Plain type.** Sentence case everywhere, no all-caps labels. Semibold for headings and the big
  numbers, regular or medium for the rest; nothing bold. Status in coloured words set in the
  layout, never in a pill or a tinted box. Safety notes are the one exception.
- **Friendly, not cute.** Rounded shapes and encouraging copy. No confetti or mascots.
- **Honest and kind.** Off-plan is stated plainly and gently ("2 km short today, that's fine").
  Safety warnings are the one place the UI is firm: a tinted box (`SafetyNote`).
- **Charts read at a glance.** One line or one bar at a time, its best or latest point marked, over
  the usual range. Distance starts at zero and scales to the runner.

## Tokens

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `bg` | `#F3F5F1` | `#24272B` | Page, and the top half that holds the hero |
| `surface` | `#FFFFFF` | `#101214` | The sheet and the tab bar |
| `raised` | `#FFFFFF` | `#3A3F45` | The quieter button on `bg` |
| `dialog` | `#FFFFFF` | `#1D2023` | Sheets that open over a page |
| `soft` | `#EBF0EA` | `#2A2E32` | Tracks of pickers and steppers, quiet buttons on a sheet |
| `line` | `#DFE5DC` | `#2F3438` | Borders |
| `ink` / `muted` | `#13201A` / `#56625A` | `#F2F4F5` / `#A9B0B6` | Text |
| `quiet` | `#7D8B82` | `#737B82` | Chart marks that aren't the one to look at (3:1 on `surface`, never text) |
| `action` / `on-action` | `#17492F` / `#FFFFFF` | `#F4F6F7` / `#16181A` | The main button |
| `accent` / `on-accent` | `#17693F` / `#FFFFFF` | `#8FD6AE` / `#12291F` | Current tab, links, ticks, chart lines |
| `accent-soft` / `accent-ink` | `#E4EEE4` / `#17492F` | `#24292C` / `#D5DADD` | Today, or the selected one |
| `on-plan` / `on-plan-soft` | `#17693F` / `#E4EEE4` | `#8FD6AE` / `#1B3A2D` | Target hit |
| `off-plan` / `off-plan-soft` | `#7E5A10` / `#FAEED3` | `#F0C47A` / `#36291A` | Over or under, gentle |
| `warning` / `warning-soft` | `#A02C1A` / `#FBE3DE` | `#FFA694` / `#4B221B` | Safety rules only |
| `stage-deep` / `stage-rem` / `stage-light` | `#17492F` / `#4F9A73` / `#B9DCC7` | `#8FD6AE` / `#4F9A73` / `#2B5543` | Sleep stages, always with a key |
| `map-land` / `map-park` / `map-water` | `#EEF1EA` / `#D3E5D0` / `#BCD9E2` | `#1A1D20` / `#1D2C25` / `#1A2D36` | The street map behind a route |
| `map-building` / `map-road` | `#E2E6DE` / `#FFFFFF` | `#212528` / `#363B40` | The same |
| `rounded-card` / `rounded-button` / `rounded-t-sheet` | 20px / 14px / 34px | | Shapes; main buttons are full pills |

Font: Geist via `next/font` (self-hosted at build), tabular figures on every number. Each colour
token is `light-dark(light, dark)`: dark values follow the device, unless Settings → Appearance
picks Light, Dark or Dev.
Dev is the first dark mode, all green: `globals.css` overrides the tokens that differ. Every text/background token pair the app uses meets
WCAG AA (4.5:1) in every mode; fading text with `opacity` can break that. `line` is for
decorative borders only (about 1.3:1 on `surface`), so never let a border alone carry meaning.

## Rules

- Use the token names (`bg-surface`, `text-muted`, `rounded-card`), never raw hex or arbitrary values.
- Phone width first. Touch targets at least 44px. Text contrast WCAG AA.
- Components never fetch data; pages pass it in.
- Anything that opens over a page is a `BottomSheet`: it drags down to close and handles Escape, the
  backdrop, focus and closing when the page changes. `SheetRow` is one with its settings row.
- A link that goes a step deeper has `transitionTypes={DEEPER}`, so its page slides in; Back slides it out.
  Tabs switch at once. Pages are wrapped in `Page` for this.
- Every page has its loading screen in `Loading.tsx`: its title and outlines laid out like the page. Change
  one with the other, so nothing jumps when the page arrives.
- An edit that saves straight away shows at once with `useOptimistic`, and goes back if it's refused.
