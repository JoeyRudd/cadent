<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img src="docs/images/hero-light.png" alt="Cadent on two phones: today's planned run, and the week so far against the plan">
</picture>

# Cadent

[![CI](https://github.com/JoeyRudd/cadent/actions/workflows/ci.yml/badge.svg)](https://github.com/JoeyRudd/cadent/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-17492f)](LICENSE)

A personal running coach. Cadent shows today's planned run, compares the week with what my Garmin
recorded, and flags anything in the plan that breaks an injury-prevention rule.

I built it for my own half-marathon training (Toronto, May 2, 2027). It runs on a home server and I
open it on my phone.

## What it does

- **Today:** the session to run, how last night went, and the week at a glance.
- **Week:** distance and time against the plan. Drag a run to move it, or add and delete runs.
- **Run detail:** splits, pace against the target range, heart rate, time in zones and laps.
- **Last night:** sleep, HRV and resting heart rate against what's usual for you.
- **Plan check:** every planned session tested against the safety rules.
- **Plan editor:** change any run or week in a draft, then make it your plan. Start from your usual week,
  or paste a plan from any AI.
- **Claude connector:** ask Claude about your training, or have it move a run, change a distance or
  import a new plan. Changes that add a safety error are refused.

<table>
  <tr>
    <td width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/charts-dark.png"><img src="docs/images/charts-light.png" alt="Pace and heart rate charts for a workout, with the target pace shaded"></picture></td>
    <td width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/night-dark.png"><img src="docs/images/night-light.png" alt="Last night's HRV, sleep and resting heart rate, with the last 14 nights"></picture></td>
    <td width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/caught-dark.png"><img src="docs/images/caught-light.png" alt="Plan check reporting a 23 km long run over the 19.7 km limit"></picture></td>
  </tr>
  <tr>
    <td align="center">Pace against the target</td>
    <td align="center">Last night against your usual</td>
    <td align="center">A long run that jumps too far</td>
  </tr>
</table>

<sub>Screenshots are the real app with made-up runs and sleep data.</sub>

## The safety rules

| Rule | What it checks |
| --- | --- |
| Long run spike | A long run is at most 110% of the longest run in the 30 days before it |
| Rest day | Every week keeps one day with no running or lifting |
| Long run after lifting | No full-body lift the day before a long run |
| Minimum run | No run under 5 km, except a race-week shakeout |

The first one follows a study of over 5,000 runners
([Frandsen et al., 2025](https://doi.org/10.1136/bjsports-2024-109380)). It counts what you actually
ran up to today, so a short week lowers the next limit. The rules are in
[`src/lib/rules.ts`](src/lib/rules.ts).

## How it works

```mermaid
flowchart TB
  watch[Garmin watch] --> garmin[Garmin Connect]
  garmin -->|hourly, 6am to noon| sync[Python sync]
  subgraph server[Docker on the home server]
    sync --> db[(SQLite)]
    db <--> app[Next.js app]
  end
  app <-->|Tailscale| phone[Phone]
  app <-->|MCP and OAuth| claude[Claude]
```

- **One Next.js app** does the pages and the data, with no separate API server.
- **Python only talks to Garmin**, because its Garmin library is the best maintained one.
- **SQLite** keeps everything in one file. Every row belongs to an account.
- **Private by default.** The app is only reachable over Tailscale. If the Claude connector is on,
  only its own paths are public.
- **It deploys itself.** When CI passes on `main`, the server pulls the new version, backs up the
  database and rebuilds.

[DECISIONS.md](DECISIONS.md) explains each choice, and [DESIGN.md](DESIGN.md) covers the look.

**Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS 4, SQLite, Better Auth, Python, Docker,
Tailscale, GitHub Actions.

## Run it

You need Node 24 and pnpm.

```bash
git clone https://github.com/JoeyRudd/cadent.git
cd cadent
pnpm install
pnpm dev
```

Open `http://localhost:3000` and create an account. Then go to Settings, import a plan
([`data/plan.json`](data/plan.json) is an example) and connect Garmin. The Garmin sync also needs
[uv](https://docs.astral.sh/uv/).

To host it yourself, follow [docs/home-server.md](docs/home-server.md).

| Command | What it does |
| --- | --- |
| `pnpm check` | Lint, types and tests |
| `uv run --project sync pytest sync` | Tests for the Garmin sync |
| `pnpm try-claude` | Starts the app with the Claude connector on |

## How I build it

I build Cadent with Claude Code as a pair programmer. Features are built on a branch with tests, CI
runs lint, types and tests, and I read the diff before merging. [CLAUDE.md](CLAUDE.md) holds the
project rules Claude follows.

## Disclaimer

Cadent is a planning aid, not medical advice.

## Licence

MIT, see [LICENSE](LICENSE).
