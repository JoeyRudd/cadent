import Link from "next/link";

import { Chevron } from "@/components/Chevron";
import { StatusPill } from "@/components/StatusPill";
import { ROW_LINK } from "@/components/iconButton";
import {
  changedNote,
  dayOfMonth,
  distance,
  paceIn,
  perUnit,
  runTime,
  runLabel,
  targetText,
  timeAndPace,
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
  const { units } = prefs;
  const ran = day.recorded > 0;
  const hasRun = day.runs.length > 0 || ran;
  const planned = day.runs.map((run) => `${runLabel(run)} ${targetText(run, prefs)}`).join(" + ");
  // "After the run" only while there is one: a lift stays put when its day's run moves away.
  const lifts = day.lifts.map((lift) => `${lift.name} lift${lift.after_run && hasRun ? ", after the run" : ""}`).join(" + ");
  const detail = note(day);
  const changed = day.runs.map((run) => changedNote(run, units)).find((n) => n !== undefined);
  // The headline figure is on the right, so the line under the plan carries the other one and the pace.
  const pace = day.pace_s_per_km === null ? "" : ` · ${paceIn(day.pace_s_per_km, units)} ${perUnit(units)}`;
  const [actual, other] =
    prefs.measure === "time"
      ? [runTime(day.duration_s), `${distance(day.actual_m, units)}${pace}`]
      : [distance(day.actual_m, units), timeAndPace(day.duration_s, day.pace_s_per_km, units)];
  const recorded = ran ? `${other}${day.recorded > 1 ? ` · ${day.recorded} runs` : ""}` : undefined;
  const tint = isToday ? "bg-accent-soft text-accent-ink" : "";
  const quiet = isToday ? "" : "text-muted";
  const size = hasRun || lifts || day.lifted > 0 ? "min-h-16 py-3" : "min-h-12 py-2";
  const className = `flex items-center gap-3 px-4 ${size} ${tint}`;

  const content = (
    <>
      <div className="w-10 text-center">
        <p className={`text-xs font-medium ${quiet}`}>{weekday(day.date)}</p>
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
            {lifts}
            {day.lifted > 0 && (
              <>
                {" · "}
                <span className="text-on-plan">done</span>
              </>
            )}
          </p>
        )}
        {!lifts && day.lifted > 0 && <p className={`text-sm ${quiet}`}>Bonus lift</p>}
        {detail && <p className={`text-sm ${quiet}`}>{detail}</p>}
      </div>
      {/* Only once there's a result to show, so a day still to come keeps the room for its plan. */}
      {(ran || day.status === "missed") && (
        <div className="flex w-20 flex-col items-end gap-1">
          {ran && <p className="font-semibold">{actual}</p>}
          <StatusPill status={day.status} />
        </div>
      )}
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
