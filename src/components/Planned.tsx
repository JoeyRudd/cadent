import Link from "next/link";

import { Chevron } from "@/components/Chevron";
import { OPEN_LINK } from "@/components/iconButton";
import { SessionSteps, type Step } from "@/components/WorkoutBlocks";
import { extraLabel, paceIn, paceTarget, perUnit, runLabel, shortDayLabel, targetText, zoneLabel, type Prefs } from "@/lib/format";
import { DEEPER } from "@/lib/navigation";
import { goalPace, type Lift, type Plan, type Run } from "@/lib/plan";
import { paceOf } from "@/lib/week";

// A run still to do, step by step: a workout's blocks or the one steady run, then what comes after it.
export function Session({ run, lift, plan, prefs }: { run: Run; lift?: Lift; plan: Plan; prefs: Prefs }) {
  const { units } = prefs;
  // A run by heart rate has no pace to hold, so what its time and distance work out to is only a guide.
  const pace = run.duration_s !== undefined && paceOf(run.distance_m, run.duration_s);
  const guide = run.pace_s_per_km === undefined && run.zone && pace && `about ${paceIn(pace, units)} ${perUnit(units)} but go by heart rate`;
  const hold = [run.zone && zoneLabel(run.zone), run.pace_s_per_km !== undefined && paceTarget(run.pace_s_per_km, units), guide];
  const steady: Step = { amount: targetText(run, prefs), name: runLabel(run), detail: hold.filter(Boolean).join(", "), main: true };
  const after = [
    ...(run.extras ?? []).map((extra) => ({ amount: "Then", name: extraLabel(extra) })),
    ...(lift ? [{ amount: lift.after_run ? "After" : "Also", name: `${lift.name} lift` }] : []),
  ];
  return (
    <section>
      <h2 className="mb-2 text-lg font-semibold">The session</h2>
      <SessionSteps blocks={run.blocks} before={run.blocks?.length ? [] : [steady]} after={after} units={units} goalPace={goalPace(plan)} />
    </section>
  );
}

/** The run after this one, opening it. `className` is its hover on whatever it sits on. */
export function UpNext({ run, prefs, className = OPEN_LINK }: { run: Run; prefs: Prefs; className?: string }) {
  return (
    <Link href={`/run/${run.date}`} transitionTypes={DEEPER} className={`-m-3 flex items-start gap-1 rounded-card p-3 ${className}`}>
      <span className="flex-1">
        <span className="block text-lg font-semibold">Up next</span>
        <span className="block text-muted">
          {runLabel(run)}, {targetText(run, prefs)}
        </span>
      </span>
      <span className="flex items-center gap-1 pt-1 text-sm text-muted">
        {shortDayLabel(run.date)}
        <Chevron />
      </span>
    </Link>
  );
}
