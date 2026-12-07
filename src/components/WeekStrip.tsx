import Link from "next/link";

import { Chevron } from "@/components/Chevron";
import { ROW_LINK } from "@/components/iconButton";
import { dist, hoursMinutes, weekProgress, weekday, type Prefs } from "@/lib/format";
import type { DayStatus, Week, WeekDay } from "@/lib/week";

// On and off plan as on the Week page's pills.
const CIRCLES: Record<DayStatus, string> = {
  done: "bg-on-plan-soft text-on-plan",
  short: "bg-off-plan-soft text-off-plan",
  over: "bg-off-plan-soft text-off-plan",
  extra: "bg-off-plan-soft text-off-plan",
  missed: "border border-dashed border-line text-muted",
  rest: "border border-dashed border-line text-muted",
  upcoming: "border border-line bg-surface text-ink",
};

/** What goes inside a day's circle: what's planned, what was run (minutes or distance), or a mark. */
function circleText(day: WeekDay, prefs: Prefs): string {
  if (day.status === "rest") return "Off";
  if (day.status === "missed") return "-";
  const upcoming = day.status === "upcoming";
  if (prefs.measure === "time") return String(Math.round((upcoming ? day.planned_s : day.duration_s) / 60));
  return dist(upcoming ? day.planned_m : day.actual_m, prefs.units);
}

/** The week's total done and planned, and their unit: "3:10" of "5:10" h, or "32.0" of "48.0" km. */
export function weekTotals(week: Week, prefs: Prefs): { done: string; planned: string; unit: string } {
  if (prefs.measure === "time") return { done: hoursMinutes(week.duration_s), planned: hoursMinutes(week.planned_s), unit: "h" };
  return { done: dist(week.actual_m, prefs.units), planned: dist(week.planned_m, prefs.units), unit: prefs.units };
}

// This week at a glance: done against the plan, then one circle per day that opens its run.
export function WeekStrip({ week, today, prefs }: { week: Week; today: string; prefs: Prefs }) {
  const byTime = prefs.measure === "time";
  const planned = byTime ? week.planned_s : week.planned_m;
  const done = byTime ? week.duration_s : week.actual_m;
  const percent = planned > 0 ? Math.min(100, (done / planned) * 100) : 0;
  const totals = weekTotals(week, prefs);

  return (
    <section className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-4.5">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">This week</h2>
        <Link
          href="/week"
          className={`-my-2 -mr-2 flex min-h-11 items-center gap-1 rounded-button px-2 text-sm font-medium text-accent ${ROW_LINK}`}
        >
          Week {week.index}
          <Chevron />
        </Link>
      </div>

      <div>
        <p className="flex items-baseline gap-1.5">
          <span className="text-4xl font-bold">{totals.done}</span>
          <span className="text-muted">
            of {totals.planned} {totals.unit}
          </span>
        </p>
        <p className="mt-0.5 text-sm text-muted">
          {weekProgress(week, today, prefs)} · {week.runs_done} of {week.runs_planned} runs
          {week.lifts_planned > 0 && `, ${week.lifts_done} of ${week.lifts_planned} lifts`}
        </p>
      </div>

      <div
        role="progressbar"
        aria-label={byTime ? "Running time this week" : "Distance this week"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
        className="h-2 overflow-hidden rounded-full bg-line"
      >
        {/* The fill width is data, so it can't be a class. */}
        <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
      </div>

      <ol className="-mx-2 grid grid-cols-7">
        {week.days.map((day) => {
          const isToday = day.date === today;
          const circle = (
            <>
              <span aria-hidden="true" className="text-xs text-muted">
                {weekday(day.date).charAt(0)}
              </span>
              {/* Colour carries the status on screen; say it in words for screen readers. */}
              <span className="sr-only">
                {weekday(day.date)}, {isToday ? "today, " : ""}
                {day.status}:
              </span>
              <span
                className={`flex size-9.5 items-center justify-center rounded-full text-xs font-semibold ${
                  isToday ? "bg-accent text-on-accent" : CIRCLES[day.status]
                }`}
              >
                {circleText(day, prefs)}
              </span>
            </>
          );
          const column = "flex min-h-11 flex-col items-center gap-1.5 py-1";
          return (
            <li key={day.date}>
              {day.runs.length > 0 || day.recorded > 0 ? (
                <Link href={`/run/${day.date}`} className={`${column} rounded-button ${ROW_LINK}`}>
                  {circle}
                </Link>
              ) : (
                <div className={column}>{circle}</div>
              )}
            </li>
          );
        })}
      </ol>
      {byTime && <p className="text-xs text-muted">Minutes per day.</p>}
    </section>
  );
}
