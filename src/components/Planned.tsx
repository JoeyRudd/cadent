import Link from "next/link";

import { Chevron } from "@/components/Chevron";
import { OPEN_LINK } from "@/components/iconButton";
import { amount, GOAL_PACE, WorkoutBlocks } from "@/components/WorkoutBlocks";
import {
  blockLabel,
  changedNote,
  duration,
  extraLabel,
  mainSet,
  paceTarget,
  runLabel,
  shortDayLabel,
  target,
  targetText,
  zoneLabel,
  type Prefs,
} from "@/lib/format";
import { goalPace, type Plan, type Run } from "@/lib/plan";

/** "Today", "Tomorrow", "In 3 days", or for a day gone by, "Planned". Both are "YYYY-MM-DD". */
function when(date: string, today: string): string {
  const days = Math.round((new Date(date).getTime() - new Date(today).getTime()) / (24 * 3600 * 1000));
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return days > 1 ? `In ${days} days` : "Planned";
}

// Run detail before the run: the plan is the news. Its time or distance is the hero, with what to hold
// (pace, heart rate) beneath; a workout then lays out its session step by step.
export function Planned({ run, plan, date, today, prefs }: { run: Run; plan: Plan; date: string; today: string; prefs: Prefs }) {
  const { units } = prefs;
  const { value, unit, backup } = target(run, prefs);
  const main = mainSet(run);
  const zone = run.zone ? plan.zones[run.zone] : undefined;
  const pace = run.pace_s_per_km ?? main?.pace_s_per_km;
  const figures = [
    pace && { label: main ? `${blockLabel(main).name} pace` : "Pace", value: paceTarget(pace, units) },
    !pace && main && GOAL_PACE.test(main.label) && { label: "Goal pace", value: paceTarget(goalPace(plan), units) },
    run.zone && { label: "Heart rate", value: `${zoneLabel(run.zone)}${zone ? ` · ${zone[0]}-${zone[1]}` : ""}` },
    main?.hr_ceiling && { label: "Heart rate", value: `Under ${main.hr_ceiling} bpm` },
    main && { label: "Reps", value: amount(main, units) },
    main?.recovery_s && { label: "Between reps", value: `${duration(main.recovery_s)} easy jog` },
    ...(run.extras ?? []).map((extra) => ({ label: "After", value: extraLabel(extra) })),
  ].filter((f): f is { label: string; value: string } => !!f);
  const changed = changedNote(run, units);

  return (
    <>
      <section className="rounded-card bg-surface p-5">
        <p className="text-sm text-muted">{when(date, today)}</p>
        <p className="mt-1 text-5xl font-semibold tracking-tight">
          {value} <span className="text-xl font-medium text-muted">{unit}</span>
        </p>
        {(backup || changed) && <p className="mt-1 text-sm text-muted">{[backup, changed].filter(Boolean).join(" · ")}</p>}
        {figures.length > 0 && (
          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
            {figures.map((f, n) => (
              <div key={n}>
                <dt className="text-xs text-muted">{f.label}</dt>
                <dd className="font-semibold">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {run.blocks && run.blocks.length > 0 && (
        <section aria-labelledby="session" className="pt-2">
          <h2 id="session" className="mb-3 text-lg font-semibold">
            The session
          </h2>
          <WorkoutBlocks blocks={run.blocks} units={units} goalPace={goalPace(plan)} />
        </section>
      )}
    </>
  );
}

/** The run after this one, as a quiet row to open it. `className` places it (a rule on top on Today's card). */
export function UpNext({ run, prefs, className = `rounded-button ${OPEN_LINK}` }: { run: Run; prefs: Prefs; className?: string }) {
  return (
    <Link href={`/run/${run.date}`} className={`-mx-2 flex min-h-14 items-center gap-3 px-2 py-3 ${className}`}>
      <span className="flex-1">
        <span className="block text-sm text-muted">Up next, {shortDayLabel(run.date)}</span>
        <span className="block font-semibold">
          {runLabel(run)} {targetText(run, prefs)}
        </span>
      </span>
      <Chevron />
    </Link>
  );
}
