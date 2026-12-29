import Link from "next/link";

import { Chevron } from "@/components/Chevron";
import { FOCUS_RING, ROW_LINK } from "@/components/iconButton";
import { dist, runTime, weekTotals, weekday, type Prefs } from "@/lib/format";
import { DEEPER } from "@/lib/navigation";
import type { Week, WeekDay } from "@/lib/week";

/** A day's main figure: what was run once anything was (today stays "upcoming" until it ends), otherwise what's planned. */
function figure(day: WeekDay, prefs: Prefs): string {
  if (day.runs.length === 0 && day.recorded === 0) return day.lifts.length > 0 ? "Lift" : "Rest";
  const ran = day.recorded > 0;
  if (prefs.measure === "time") return runTime(ran ? day.duration_s : day.planned_s).split(" ")[0];
  return dist(ran ? day.actual_m : day.planned_m, prefs.units);
}

/** Whether everything the day planned is done: its run on plan, or on a day without one, its lift. */
function isDone(day: WeekDay): boolean {
  return day.status === "done" || (day.status === "rest" && day.lifts.length > 0 && day.lifted >= day.lifts.length);
}

// This week at a glance: done against the plan, then a column per day that opens its run.
export function WeekStrip({ week, today, prefs }: { week: Week; today: string; prefs: Prefs }) {
  const totals = weekTotals(week, prefs);
  // Until there's a run to count, what the week holds says more than "0:00 of 5:05 h".
  const started = week.actual_m > 0;
  const lifts = week.lifts_planned > 0 ? `${week.lifts_planned} lifts` : "";

  return (
    <section className="flex flex-col gap-3">
      <Link href="/week" className={`-m-3 flex items-start gap-1 rounded-card p-3 ${ROW_LINK}`}>
        <div className="flex-1">
          <h2 className="text-lg font-semibold">
            {started ? `${totals.done} of ${totals.planned} ${totals.unit}` : `${week.runs_planned} runs${lifts && `, ${lifts}`}`}
          </h2>
          <p className="text-sm text-muted">
            {started
              ? `${week.runs_done} of ${week.runs_planned} runs${lifts && `, ${week.lifts_done} of ${lifts}`}`
              : `${totals.planned} ${totals.unit} of running${week.lifts_done > 0 ? `, ${week.lifts_done} of ${lifts} done` : ""}`}
          </p>
        </div>
        <span className="flex items-center gap-1 pt-1 text-sm text-muted">
          This week
          <Chevron />
        </span>
      </Link>

      <ol className="-mx-3 grid grid-cols-7">
        {week.days.map((day) => {
          const isToday = day.date === today;
          const isRunDay = day.runs.length > 0 || day.recorded > 0;
          const offPlan = day.status === "short" || day.status === "over" || day.status === "extra";
          const column = `flex min-h-20 flex-col items-center gap-0.5 rounded-card py-2.5 ${isToday ? "bg-accent-soft" : ""}`;
          const content = (
            <>
              <span aria-hidden="true" className={`flex items-center gap-0.5 text-xs ${isToday ? "font-semibold" : "text-muted"}`}>
                {weekday(day.date)}
                {isDone(day) && <Check />}
              </span>
              {/* Colour and the tick carry the status on screen; say it in words for screen readers. */}
              <span className="sr-only">
                {weekday(day.date)}, {isToday ? "today, " : ""}
                {isDone(day) ? "done" : day.status}:
              </span>
              <span
                className={`leading-6 ${isRunDay ? "text-lg font-semibold" : "text-xs text-muted"} ${
                  offPlan ? "text-off-plan" : day.status === "missed" ? "text-muted line-through" : ""
                }`}
              >
                {figure(day, prefs)}
              </span>
              {/* The lift by its first word: "Upper", "Legs", "Full". */}
              {day.lifts.length > 0 && <span className="text-xs font-medium">{day.lifts[0].name.split(/[ -]/)[0]}</span>}
            </>
          );
          return (
            <li key={day.date}>
              {isRunDay ? (
                <Link href={`/run/${day.date}`} transitionTypes={DEEPER} className={`${column} ${isToday ? FOCUS_RING : ROW_LINK}`}>
                  {content}
                </Link>
              ) : (
                <div className={column}>{content}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Check() {
  return (
    <svg
      className="size-3 text-accent"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
