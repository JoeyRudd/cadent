import Link from "next/link";

import { Chevron } from "@/components/Chevron";
import { StatusPill } from "@/components/StatusPill";
import { ROW_LINK } from "@/components/iconButton";
import {
  changedNote,
  clock,
  dayOfMonth,
  dist,
  paceIn,
  perUnit,
  runTime,
  runTypeLabel,
  target,
  weekday,
  type Prefs,
} from "@/lib/format";
import type { WeekDay } from "@/lib/week";

/** Gentle words for an off-plan day. */
function note({ status }: WeekDay): string | undefined {
  if (status === "short") return "Short, that's fine";
  if (status === "over") return "Over, keep the next one easy";
  if (status === "missed") return "Skipped, that's fine";
  if (status === "extra") return "Bonus run";
}

// One day of the week: what was planned, what was run, and how that compares. A day with a run
// links to its detail.
export function WeekDayRow({ day, isToday, prefs }: { day: WeekDay; isToday: boolean; prefs: Prefs }) {
  const ran = day.recorded > 0;
  const hasRun = day.runs.length > 0 || ran;
  const planned = day.runs
    .map((run) => {
      const { value, unit } = target(run, prefs);
      return `${runTypeLabel(run.type)} ${value} ${unit}`;
    })
    .join(" + ");
  const lifts = day.lifts.map((lift) => (lift.after_run ? `${lift.name}, after the run` : lift.name)).join(" + ");
  const detail = note(day);
  const changed = day.runs.map((run) => changedNote(run, prefs.units)).find((n) => n !== undefined);
  // The headline figure is on the right, so this line carries the other one and the pace.
  const pace = day.pace_s_per_km === null ? "" : ` · ${paceIn(day.pace_s_per_km, prefs.units)} ${perUnit(prefs.units)}`;
  const recorded = ran
    ? `${prefs.measure === "time" ? `${dist(day.actual_m, prefs.units)} ${prefs.units}` : clock(day.duration_s)}${pace}${
        day.recorded > 1 ? ` · ${day.recorded} runs` : ""
      }`
    : undefined;
  const actual = ran ? (prefs.measure === "time" ? runTime(day.duration_s) : `${dist(day.actual_m, prefs.units)} ${prefs.units}`) : undefined;
  const tint = isToday ? "bg-accent-soft text-accent-ink" : "";
  const quiet = isToday ? "" : "text-muted";
  const size = hasRun || lifts || day.lifted > 0 ? "min-h-16 py-3" : "min-h-12 py-2";
  const className = `flex items-center gap-3 px-4 ${size} ${tint}`;

  const content = (
    <>
      <div className="w-10 text-center">
        <p className={`text-xs font-medium uppercase ${quiet}`}>{weekday(day.date)}</p>
        <p className="text-lg font-semibold">
          {dayOfMonth(day.date)}
          {isToday && <span className="sr-only"> (today)</span>}
        </p>
      </div>
      <div className="min-w-0 flex-1">
        <p className={planned || ran ? "font-medium" : quiet}>{planned || (ran ? "Run" : lifts ? "No run" : "Rest")}</p>
        {changed && <p className={`text-sm ${quiet}`}>{changed}</p>}
        {recorded && <p className={`text-sm ${quiet}`}>{recorded}</p>}
        {lifts && (
          <p className={`text-sm ${quiet}`}>
            Lift: {lifts}
            {day.lifted > 0 && " · done"}
          </p>
        )}
        {!lifts && day.lifted > 0 && <p className={`text-sm ${quiet}`}>Bonus lift</p>}
        {detail && <p className={`text-sm ${quiet}`}>{detail}</p>}
      </div>
      <div className="flex w-20 flex-col items-end gap-1">
        {actual && <p className="font-semibold">{actual}</p>}
        <StatusPill status={day.status} />
      </div>
      {hasRun && <Chevron />}
    </>
  );

  return hasRun ? (
    <Link href={`/run/${day.date}?from=week`} className={`${className} ${ROW_LINK}`}>
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}
