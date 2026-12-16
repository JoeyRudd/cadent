import Link from "next/link";

import { Chevron } from "@/components/Chevron";
import { OPEN_LINK } from "@/components/iconButton";
import { dist, weekProgress, weekTotals, weekday, type Prefs } from "@/lib/format";
import type { DayStatus, Week, WeekDay } from "@/lib/week";

// On and off plan as on the Week page's pills.
const CIRCLES: Record<DayStatus, string> = {
  done: "bg-on-plan-soft text-on-plan",
  short: "bg-off-plan-soft text-off-plan",
  over: "bg-off-plan-soft text-off-plan",
  extra: "bg-off-plan-soft text-off-plan",
  missed: "border border-dashed border-line text-muted",
  rest: "border border-dashed border-line text-muted",
  upcoming: "border border-muted text-ink",
};

/** What goes inside a day's circle: what's planned, what was run (minutes or distance), or a mark. */
function circleText(day: WeekDay, prefs: Prefs): string {
  if (day.status === "rest") return day.lifts.length > 0 ? "Lift" : "Off";
  if (day.status === "missed") return "-";
  // What was run once anything was (today stays "upcoming" until it ends), otherwise what's planned.
  const ran = day.recorded > 0;
  if (prefs.measure === "time") return String(Math.round((ran ? day.duration_s : day.planned_s) / 60));
  return dist(ran ? day.actual_m : day.planned_m, prefs.units);
}

/** How far along the week is (weekTotals' percent), by time or by distance. */
export function WeekBar({ percent, prefs }: { percent: number; prefs: Prefs }) {
  return (
    <div
      role="progressbar"
      aria-label={prefs.measure === "time" ? "Running time this week" : "Distance this week"}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      className="h-2 overflow-hidden rounded-full bg-line"
    >
      {/* The fill width is data, so it can't be a class. */}
      <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
    </div>
  );
}

// This week at a glance: done against the plan, then one circle per day that opens its run.
export function WeekStrip({ week, today, prefs }: { week: Week; today: string; prefs: Prefs }) {
  const totals = weekTotals(week, prefs);

  return (
    <section className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">This week</h2>
        <Link
          href="/week"
          className={`-my-2 -mr-2 flex min-h-11 items-center gap-1 rounded-button px-2 text-sm font-medium text-accent ${OPEN_LINK}`}
        >
          Week {week.index}
          <Chevron />
        </Link>
      </div>

      <div>
        <p className="flex items-baseline gap-1.5">
          <span className="text-4xl font-semibold tracking-tight">{totals.done}</span>
          <span className="text-muted">
            of {totals.planned} {totals.unit}
          </span>
        </p>
        <p className="mt-0.5 text-sm text-muted">
          {weekProgress(week, today, prefs)} · {week.runs_done} of {week.runs_planned} runs
          {week.lifts_planned > 0 && `, ${week.lifts_done} of ${week.lifts_planned} lifts`}
        </p>
      </div>

      <WeekBar percent={totals.percent} prefs={prefs} />

      <ol className="-mx-2 grid grid-cols-7">
        {week.days.map((day) => {
          const isToday = day.date === today;
          const liftDay = day.lifts.length > 0;
          const circle = (
            <>
              <span aria-hidden="true" className="text-xs text-muted">
                {weekday(day.date).charAt(0)}
              </span>
              {/* Colour carries the status on screen; say it in words for screen readers. */}
              <span className="sr-only">
                {weekday(day.date)}, {isToday ? "today, " : ""}
                {day.status}
                {liftDay ? ", lift" : ""}:
              </span>
              <span
                className={`flex size-9.5 items-center justify-center rounded-full text-xs font-semibold ${
                  isToday ? "bg-accent text-on-accent" : CIRCLES[day.status]
                }`}
              >
                {circleText(day, prefs)}
              </span>
              {/* A run day's lift goes under its circle; a rest day's is in the circle itself. */}
              {day.status !== "rest" && liftDay && <span className="text-xs text-muted">Lift</span>}
            </>
          );
          const column = "flex min-h-11 flex-col items-center gap-1.5 py-1";
          return (
            <li key={day.date}>
              {day.runs.length > 0 || day.recorded > 0 ? (
                <Link href={`/run/${day.date}`} className={`${column} rounded-button ${OPEN_LINK}`}>
                  {circle}
                </Link>
              ) : (
                <div className={column}>{circle}</div>
              )}
            </li>
          );
        })}
      </ol>
      {prefs.measure === "time" && <p className="text-xs text-muted">Minutes per day.</p>}
    </section>
  );
}
