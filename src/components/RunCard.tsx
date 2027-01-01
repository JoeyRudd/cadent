import Link from "next/link";
import type { ReactNode } from "react";

import { HeroFigure } from "@/components/Hero";
import { PRIMARY_BUTTON, RAISED_BUTTON } from "@/components/iconButton";
import { StatusWord } from "@/components/StatusWord";
import { amount, GOAL_PACE, recovery } from "@/components/WorkoutBlocks";
import {
  blockLabel,
  changedNote,
  distance,
  extraLabel,
  headline,
  mainSet,
  paceIn,
  paceTarget,
  perUnit,
  runLabel,
  target,
  targetText,
  timeAndPace,
  zoneLabel,
  type Prefs,
  type Units,
} from "@/lib/format";
import { DEEPER } from "@/lib/navigation";
import { goalPace, type Lift, type Plan, type Run } from "@/lib/plan";
import type { WeekDay } from "@/lib/week";

// Today's run at the top of Today: its time or distance (prefs) is the number that matters, then what to
// hold. Once the run has synced, `done` says how it went; `lift` is the day's strength session, `lifted`
// whether Garmin recorded one. `children` go at the bottom (what's next, once this one is done).
export function RunCard({
  run,
  plan,
  done,
  lift,
  lifted,
  prefs,
  children,
}: {
  run: Run;
  plan: Plan;
  done?: Pick<WeekDay, "actual_m" | "duration_s" | "pace_s_per_km" | "status">;
  lift?: Lift;
  lifted?: boolean;
  prefs: Prefs;
  children?: ReactNode;
}) {
  // Once run, what was done leads and the plan steps back to the words beside it.
  const { value, unit, backup } = done ? doneFigure(run, done, prefs) : target(run, prefs);
  const { key, notes } = done ? { key: doneDetail(run, done, prefs), notes: [] } : toHold(run, plan, prefs.units);
  const details = [
    ...notes,
    lift && (lifted ? `${lift.name} lift done` : `${lift.name} lift${lift.after_run ? " after" : ""}`),
    changedNote(run, prefs.units),
  ];

  return (
    <HeroFigure title={runLabel(run)} aside={done && <StatusWord status={done.status} />} value={value} unit={unit} backup={backup} line={key} details={details}>
      <div className="flex gap-2.5">
        <Link href={`/run/${run.date}`} transitionTypes={DEEPER} className={`flex flex-1 items-center justify-center ${PRIMARY_BUTTON}`}>
          {done ? "See your run" : "Session details"}
        </Link>
        {/* One tap to the edit sheet: a run still to do can change length, or move unless Cadent lined it up itself. */}
        {!done && (
          <Link href={`/run/${run.date}#edit`} transitionTypes={DEEPER} className={RAISED_BUTTON}>
            Edit
          </Link>
        )}
      </div>
      {children}
    </HeroFigure>
  );
}

/** What to hold on a run still to do: the one line that matters, and the rest beneath it. */
export function toHold(run: Run, plan: Plan, units: Units): { key?: string; notes: string[] } {
  const extras = (run.extras ?? []).map((extra) => `Then ${extraLabel(extra).toLowerCase()}`);
  const main = mainSet(run);
  if (main) {
    const between = recovery(main, units);
    const pace = main.pace_s_per_km ?? run.pace_s_per_km ?? (GOAL_PACE.test(main.label) ? goalPace(plan) : undefined);
    const hold = [
      main.hr_ceiling && `under ${main.hr_ceiling} bpm`,
      between && `${between} jog between`,
    ].filter(Boolean);
    // What comes before the main set, in the plan's words: "Warm-up and drills first".
    const before = run.blocks!.slice(0, run.blocks!.indexOf(main)).map((block) => block.label.toLowerCase());
    return {
      key: main.steps ? blockLabel({ ...main, recovery_s: undefined, recovery_m: undefined }, units).detail : `${amount(main, units)}${pace ? ` at ${paceTarget(pace, units)}` : ""}`,
      notes: [hold.join(", "), before.length > 0 && `${new Intl.ListFormat("en-US").format(before)} first`, ...extras]
        .filter((note): note is string => !!note)
        .map((note) => note.charAt(0).toUpperCase() + note.slice(1)),
    };
  }
  const range = run.zone ? plan.zones[run.zone] : undefined;
  const zone = run.zone && zoneLabel(run.zone);
  const pace = run.pace_s_per_km === undefined ? undefined : paceTarget(run.pace_s_per_km, units);
  const steady = !pace && extras.length === 0 && "one steady effort";
  const [key, ...rest] = [range && `${range[0]} to ${range[1]} bpm`, zone, pace, steady].filter((part): part is string => !!part);
  return { key, notes: [rest.join(", "), ...extras].filter(Boolean) };
}

type Done = { actual_m: number; duration_s: number; pace_s_per_km: number | null };

/** What was run, in the same measure as the plan's headline, with the plan as its backup: "46" "min" "of 70 min planned". */
function doneFigure(run: Run, done: Done, prefs: Prefs) {
  const amounts = { distance_m: done.actual_m, duration_s: run.duration_s === undefined ? undefined : done.duration_s };
  return { ...headline(amounts, prefs), backup: `of ${targetText(run, prefs)} planned` };
}

/** The rest of a finished run, leaving out the figure the headline shows: "7.0 km · 6:35 /km" or "46:21 · 6:35 /km". */
function doneDetail(run: Run, done: Done, prefs: Prefs): string {
  if (prefs.measure !== "time" || run.duration_s === undefined) return timeAndPace(done.duration_s, done.pace_s_per_km, prefs.units);
  const pace = done.pace_s_per_km === null ? "" : ` · ${paceIn(done.pace_s_per_km, prefs.units)} ${perUnit(prefs.units)}`;
  return `${distance(done.actual_m, prefs.units)}${pace}`;
}
