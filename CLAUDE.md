# Cadent

Personal running coach: shows today's planned run, compares the week with Garmin data, and checks
the plan against safety rules. Next.js (App Router) + TypeScript + Tailwind; a small Python script
syncs Garmin. Accounts with per-user data, hosted at home.

@AGENTS.md

## Commands

- `pnpm dev`: run the app.
- `pnpm fresh`: stop anything on ports 3000–3009, start the app and open it in the browser.
- `pnpm try-claude`: start the app with the Claude connector on and open Claude Code connected to it.
- `pnpm check`: lint + typecheck + tests. Run before saying you're done.

## Layout

- `src/app/`: pages. `src/app/globals.css`: design tokens (see DESIGN.md).
- `data/plan.json`: the shipped plan (`cadent.plan/v1`); users' own plans are in the database.

## Rules

- Smallest change that works. Reuse what exists before writing something new; no abstraction until code repeats 3 times.
- No new dependency without asking.
- Match the style and names of the surrounding code.
- Metres and seconds internally; format only for display.
- UI: token names only (DESIGN.md), never raw hex or arbitrary Tailwind values.
- Never loosen a safety-rule test to make it pass; ask instead.
- Commits are Joey's: no Co-Authored-By trailer or "Generated with Claude Code" line.

## Finishing a feature

Match the check to the risk. Write it right the first time (see Rules) rather than relying on review.

- Every change: `pnpm check`; for changes in `sync/`, also `uv run --project sync pytest sync`.
- UI and copy changes: nothing more; check it in the browser.
- Before opening a PR: `/code-review low`, once for the whole PR, not after every round.
- Changes to safety rules, Garmin sync or token handling, or the plan format: `/code-review medium`.
- `/simplify` only when Joey asks, or after a large feature or refactor.

Fix what the checks find, then say it's done.
