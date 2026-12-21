import Link from "next/link";
import type { ReactNode } from "react";

import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/iconButton";
import { StatusWord } from "@/components/StatusWord";
import {
  blockLabel,
  changedNote,
  distance,
  extraLabel,
  headline,
  paceIn,
  paceTarget,
  perUnit,
  runLabel,
  target,
  targetText,
  timeAndPace,
  zoneLabel,
  type Prefs,
} from "@/lib/format";
import type { Lift, Plan, Run } from "@/lib/plan";
import type { WeekDay } from "@/lib/week";

// Today's run as the hero card: its time or distance (prefs) is the number that matters. Once the run
// has synced, `done` says how it went; `lift` is the day's strength session, `lifted` whether Garmin
// recorded one. `children` go at the bottom (what's next, once this one is done).
export function RunCard({
  run,
  zones,
  number,
  done,
  lift,
  lifted,
  prefs,
  children,
}: {
  run: Run;
  zones: Plan["zones"];
  /** "Run 3 of 4". */
  number?: string;
  done?: Pick<WeekDay, "actual_m" | "duration_s" | "pace_s_per_km" | "status">;
  lift?: Lift;
  lifted?: boolean;
  prefs: Prefs;
  children?: ReactNode;
}) {
  const range = run.zone ? zones[run.zone] : undefined;
  // The targets to hold to, until the run is done.
  const pills = done
    ? []
    : [
        run.zone && `${zoneLabel(run.zone)}${range ? ` · ${range[0]}-${range[1]} bpm` : ""}`,
        run.pace_s_per_km !== undefined && paceTarget(run.pace_s_per_km, prefs.units),
        ...(run.extras ?? []).map((extra) => `+ ${extraLabel(extra)}`),
      ].filter((pill): pill is string => !!pill);
  // Once run, what was done leads and the plan steps back to the line beneath.
  const { value, unit, backup } = done ? doneFigure(run, done, prefs) : target(run, prefs);
  const changed = changedNote(run, prefs.units);

  return (
    <section className="flex flex-col gap-3.5 rounded-card bg-accent-soft p-5.5 text-accent-ink">
      <div className="flex items-baseline gap-2">
        <p className="flex-1 text-sm font-medium">
          Today · {runLabel(run)}
          {number && <span className="font-normal"> · {number}</span>}
        </p>
        {done && <StatusWord status={done.status} />}
      </div>

      <div className="text-ink">
        <p className="flex items-baseline gap-2">
          <span className="text-7xl font-semibold leading-none tracking-tighter">{value}</span>
          <span className="text-2xl font-medium">{unit}</span>
        </p>
        {backup && <p className="mt-1 text-accent-ink">{backup}</p>}
      </div>
      {changed && <p className="-mt-1.5 text-sm">{changed}</p>}

      {pills.length > 0 && <p className="text-sm text-ink">{pills.join(" · ")}</p>}

      {done && <p className="text-sm text-ink">{doneDetail(run, done, prefs)}</p>}

      {run.blocks && !done && (
        <ol className="space-y-3 border-t border-accent-ink/20 pt-4">
          {run.blocks.map((block, i) => {
            const { name, detail } = blockLabel(block, prefs.units);
            return (
              <li key={i} className="text-sm">
                <p className="font-medium">{name}</p>
                {detail && <p>{detail}</p>}
              </li>
            );
          })}
        </ol>
      )}

      {lift && (
        <p className="text-sm">
          {lift.after_run ? `Lift after: ${lift.name}` : `Lift: ${lift.name}`}
          {lifted && " · done"}
        </p>
      )}

      <div className="flex gap-2">
        <Link href={`/run/${run.date}`} className={`flex flex-1 items-center justify-center ${PRIMARY_BUTTON}`}>
          {done ? "See your run" : "See session details"}
        </Link>
        {/* One tap to the edit sheet: a run still to do can change length, or move unless Cadent lined it up itself. */}
        {!done && (
          <Link href={`/run/${run.date}#edit`} className={`bg-surface px-5 ${SECONDARY_BUTTON}`}>
            Edit
          </Link>
        )}
      </div>
      {children}
    </section>
  );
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
