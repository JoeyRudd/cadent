import Link from "next/link";

import { StatusWord } from "@/components/StatusWord";
import { FOCUS_RING, ROW_LINK } from "@/components/iconButton";
import { changedNote, distance, runLabel, runTime, targetText, timeAndPace, weekday, type Prefs } from "@/lib/format";
import { DEEPER } from "@/lib/navigation";
import type { WeekDay } from "@/lib/week";

/** Gentle words for an off-plan day. */
function note({ status }: WeekDay): string | undefined {
  if (status === "short") return "Short, that's fine";
  if (status === "over") return "Over, keep the next one easy";
  if (status === "missed") return "Skipped, that's fine";
  if (status === "extra") return "Bonus run";
}

/** A day still to come's other amount: its distance beside a time, or its time beside a distance. */
function otherAmount({ runs: [run], planned_m }: WeekDay, { measure, units }: Prefs): string | undefined {
  if (run?.duration_s === undefined) return undefined;
  return measure === "time" ? distance(planned_m, units) : runTime(run.duration_s);
}

// One day of the week: what was planned, what was run, and how that compares. A day with a run
// links to its detail, or to `href`; with null, to nowhere.
export function WeekDayRow({ day, isToday, prefs, href = `/run/${day.date}?from=week` }: { day: WeekDay; isToday: boolean; prefs: Prefs; href?: string | null }) {
  const { units } = prefs;
  const ran = day.recorded > 0;
  const hasRun = day.runs.length > 0 || ran;
  const planned = day.runs.map((run) => `${runLabel(run)}, ${targetText(run, prefs)}`).join(" + ");
  // "After the run" only while there is one: a lift stays put when its day's run moves away.
  const lifts = day.lifts.map((lift) => `${lift.name} lift${lift.after_run && hasRun ? " after" : ""}`).join(" + ");
  const lifted = day.lifts.length > 0 && day.lifted >= day.lifts.length;
  const details = [
    ...day.runs.map((run) => changedNote(run, units)),
    ran && `${distance(day.actual_m, units)} · ${timeAndPace(day.duration_s, day.pace_s_per_km, units)}${day.recorded > 1 ? ` · ${day.recorded} runs` : ""}`,
    // On a day without a run the lift is the row's name already.
    hasRun && lifts && `${lifts}${lifted ? ", done" : ""}`,
    !lifts && day.lifted > 0 && "Bonus lift",
    note(day),
  ].filter(Boolean);
  const quiet = isToday ? "text-accent-ink" : "text-muted";
  const done = day.status === "done" || (!hasRun && lifted);
  const className = "flex min-h-14 items-center gap-2 rounded-card py-2 pl-3";

  const content = (
    <>
      <p className={`w-12 shrink-0 text-sm ${isToday ? "font-semibold" : "text-muted"}`}>
        {weekday(day.date)}
        {isToday && <span className="sr-only"> (today)</span>}
      </p>
      <div className="min-w-0 flex-1">
        <p className={hasRun || lifts ? "font-semibold" : quiet}>{planned || (ran ? "Run" : lifts || "Rest")}</p>
        {details.map((detail, n) => (
          <p key={n} className={`text-sm ${quiet}`}>
            {detail}
          </p>
        ))}
      </div>
      {done ? <Done /> : ran || day.status === "missed" ? <StatusWord status={day.status} /> : <p className={`text-sm ${quiet}`}>{otherAmount(day, prefs)}</p>}
    </>
  );

  return hasRun && href ? (
    <Link href={href} transitionTypes={DEEPER} className={`${className} ${isToday ? FOCUS_RING : ROW_LINK}`}>
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}

function Done() {
  return (
    <>
      <span className="sr-only">Done</span>
      <svg
        aria-hidden="true"
        className="size-5 shrink-0 text-on-plan"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </>
  );
}
