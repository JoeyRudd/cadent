import Link from "next/link";
import type { ReactNode } from "react";

import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/iconButton";
import { StatusPill } from "@/components/StatusPill";
import {
  blockLabel,
  changedNote,
  distance,
  extraLabel,
  paceTarget,
  runTypeLabel,
  target,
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
  const pills = [
    run.zone && `${zoneLabel(run.zone)}${range ? ` · ${range[0]}-${range[1]} bpm` : ""}`,
    run.pace_s_per_km !== undefined && paceTarget(run.pace_s_per_km, prefs.units),
    ...(run.extras ?? []).map((extra) => `+ ${extraLabel(extra)}`),
  ].filter((pill): pill is string => !!pill);
  const { value, unit, backup } = target(run, prefs);
  const changed = changedNote(run, prefs.units);

  return (
    <section className="flex flex-col gap-3.5 rounded-card bg-accent-soft p-5.5 text-accent-ink">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold uppercase tracking-wider">Today · {runTypeLabel(run.type)}</p>
        {number && <p className="rounded-full bg-surface px-2.5 py-1 text-xs font-semibold">{number}</p>}
      </div>

      <div className="text-ink">
        <p className="flex items-baseline gap-2">
          <span className="text-7xl font-bold leading-none tracking-tight">{value}</span>
          <span className="text-2xl font-semibold">{unit}</span>
        </p>
        {backup && <p className="mt-1 text-accent-ink">{backup}</p>}
      </div>
      {changed && <p className="-mt-1.5 text-sm">{changed}</p>}

      {pills.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {pills.map((pill, i) => (
            <li key={i} className="rounded-full bg-surface px-2.5 py-1.5 text-sm text-ink">
              {pill}
            </li>
          ))}
        </ul>
      )}

      {done && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink">
          <span className="font-semibold">
            Done: {distance(done.actual_m, prefs.units)}, {timeAndPace(done.duration_s, done.pace_s_per_km, prefs.units)}
          </span>
          <StatusPill status={done.status} />
        </p>
      )}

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
        {/* One tap to the day picker: a run still to do can move, unless Cadent lined it up itself. */}
        {!done && !run.lined_up && (
          <Link href={`/run/${run.date}#move`} className={`bg-surface px-5 ${SECONDARY_BUTTON}`}>
            Move
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}
