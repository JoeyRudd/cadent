import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { AskClaude } from "@/components/AskClaude";
import { Chevron } from "@/components/Chevron";
import { ICON_BUTTON, ROW_LINK } from "@/components/iconButton";
import { NoPlan } from "@/components/NoPlan";
import { Stat } from "@/components/Stat";
import { WeekDayRow } from "@/components/WeekDayRow";
import { weekTotals } from "@/components/WeekStrip";
import { activitiesBetween } from "@/lib/activities";
import { changedPlan } from "@/lib/changes";
import { checkPlan } from "@/lib/check";
import { paceIn, perUnit, shortDate, target, weekProgress, weeksAway, type Prefs } from "@/lib/format";
import { currentPlan } from "@/lib/moves";
import { connectorUrls } from "@/lib/oauth";
import { localDate } from "@/lib/plan";
import { verifySession } from "@/lib/session";
import { addDays, dayParam, mondayOf, neighbourWeeks, weekBounds, weekOf, type Week } from "@/lib/week";

export default function WeekPage({ searchParams }: PageProps<"/week">) {
  return (
    <main className="mx-auto max-w-md px-4 py-8 md:max-w-xl">
      <Suspense fallback={<WeekPlaceholder />}>
        <ShownWeek searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/** Empty blocks the size of the header, the weeks and the summary, so the page doesn't jump when the week streams in. */
function WeekPlaceholder() {
  return (
    <div aria-hidden="true">
      <div className="h-14" />
      <div className="h-11" />
      <div className="h-48 rounded-card bg-surface" />
      <div className="mt-4 h-96 rounded-card bg-surface" />
    </div>
  );
}

const weekHref = (start: string) => `/week?start=${start}`;

// Reads the clock and the database, so it renders per request instead of at build time.
// `?start=` picks the week (any day in it works); without it, this week.
async function ShownWeek({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { start: param } = await searchParams;
  await connection();
  const user = await verifySession();
  const today = localDate(new Date(), user.timeZone);
  const plan = currentPlan(user.id, today);
  if (!plan) return <NoPlan />;
  const day = dayParam(param) ?? today;
  const bounds = weekBounds(plan, day);
  const start = bounds?.start ?? mondayOf(day);
  const activities = activitiesBetween(user.id, addDays(start, -7), addDays(start, 6));
  const week = bounds && weekOf(plan, activities, today, day);
  const previous = bounds && weekOf(plan, activities, today, addDays(start, -7));
  const thisWeek = weekBounds(plan, today)?.start ?? mondayOf(today);
  const { prev, next } = neighbourWeeks(plan, start);
  const last = plan.weeks[plan.weeks.length - 1].index;

  const header = (
    <>
      <header className="flex items-center gap-2">
        <PageLink start={prev} label="Previous week" path="M15 6l-6 6 6 6" />
        <div className="min-w-0 flex-1 text-center">
          <p className="text-sm text-muted">
            {week ? `Week ${week.index} of ${last}${week.cutback ? " · Cutback" : ""}` : "No plan"}
          </p>
          <h1 className="text-2xl font-semibold">
            {shortDate(start)} to {shortDate(addDays(start, 6))}
          </h1>
        </div>
        <PageLink start={next} label="Next week" path="M9 6l6 6-6 6" />
      </header>

      {/* Always one line tall, so the weeks below don't move when you change week. */}
      <div className="flex h-11 items-center justify-center gap-3">
        {start === thisWeek ? (
          <span className="rounded-full bg-accent-soft px-3 py-0.5 text-sm font-medium text-accent-ink">This week</span>
        ) : (
          <>
            <span className="text-sm text-muted">{weeksAway(start, thisWeek)}</span>
            <Link
              href="/week"
              className="flex min-h-11 items-center rounded-full px-3 text-sm font-medium text-accent hover:bg-accent-soft active:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
            >
              Back to this week
            </Link>
          </>
        )}
      </div>

      {week ? (
        <>
          <Summary week={week} today={today} previous={previous} prefs={user.prefs} />
          <PlanWarnings userId={user.id} week={week} />
          <ol className="mt-4 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
            {week.days.map((d) => (
              <li key={d.date}>
                <WeekDayRow day={d} isToday={d.date === today} prefs={user.prefs} />
              </li>
            ))}
          </ol>
          {connectorUrls() && (
            <div className="mt-4">
              <AskClaude
                question={`Using Cadent, look at my training week of ${week.start}. How is it going, and should I change anything in it?`}
              />
            </div>
          )}
        </>
      ) : (
        <p className="mt-4 rounded-card bg-surface p-6 text-muted">
          No plan this week. The plan runs {shortDate(plan.weeks[0].start)} to {shortDate(plan.race.date)}.
        </p>
      )}
    </>
  );

  return header;
}

/** One line when the safety rules have something to say about this week's runs, opening Plan check. */
function PlanWarnings({ userId, week }: { userId: string; week: Week }) {
  const current = changedPlan(userId);
  if (!current) return null;
  const findings = checkPlan(current.plan, current.history).filter((f) => week.start <= f.day && f.day <= week.end);
  if (findings.length === 0) return null;
  const errors = findings.some((f) => f.severity === "error");
  return (
    <Link
      href="/check"
      className={`mt-4 flex min-h-11 items-center gap-2 rounded-card border border-line bg-surface px-4 py-3 ${ROW_LINK}`}
    >
      <span className={`flex-1 font-medium ${errors ? "text-warning" : "text-off-plan"}`}>
        {findings.length === 1 ? "1 safety note" : `${findings.length} safety notes`} on this week
      </span>
      <Chevron />
    </Link>
  );
}

/** The week's one number (time or distance, prefs), then runs, lifts and pace (or, for a week to come, what's planned). */
function Summary({ week, today, previous, prefs }: { week: Week; today: string; previous?: Week; prefs: Prefs }) {
  const future = week.start > today;
  const byTime = prefs.measure === "time";
  const planned = byTime ? week.planned_s : week.planned_m;
  const done = byTime ? week.duration_s : week.actual_m;
  const percent = planned > 0 ? Math.min(100, (done / planned) * 100) : 0;
  const totals = weekTotals(week, prefs);
  const longest = week.days.flatMap((d) => d.runs).find((r) => r.type === "long");
  const lifts = week.lifts_planned > 0 ? `${week.lifts_done} of ${week.lifts_planned}` : null;

  return (
    <section className="mt-4 flex flex-col gap-3.5 rounded-card bg-surface p-6">
      <div>
        <p className="text-4xl font-bold">
          {future ? (
            <>
              {totals.planned} <span className="text-xl font-medium text-muted">{totals.unit} planned</span>
            </>
          ) : (
            <>
              {totals.done} <span className="text-xl font-medium text-muted">/ {totals.planned} {totals.unit}</span>
            </>
          )}
        </p>
        <p className="mt-2 text-muted">{weekProgress(week, today, prefs)}</p>
      </div>

      {!future && (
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
      )}

      <div className="grid grid-cols-3 gap-3">
        {future ? (
          <>
            <Stat value={String(week.runs_planned)} label="Runs planned" />
            <Stat value={longest ? target(longest, prefs).value : null} unit={longest && target(longest, prefs).unit} label="Long run" />
            <Stat value={String(week.lifts_planned)} label="Lifts" />
          </>
        ) : (
          <>
            <Stat value={`${week.runs_done} of ${week.runs_planned}`} label="Runs" />
            <Stat value={lifts} label="Lifts" />
            <Stat
              value={week.pace_s_per_km === null ? null : paceIn(week.pace_s_per_km, prefs.units)}
              unit={perUnit(prefs.units)}
              label="Avg pace"
            />
          </>
        )}
      </div>

      {!future && previous && previous.duration_s > 0 && (
        <p className="text-sm text-muted">
          Last week {weekTotals(previous, prefs).done} {weekTotals(previous, prefs).unit}
        </p>
      )}
    </section>
  );
}

/** Previous or next week, or an empty space of the same size at the ends of the plan. */
function PageLink({ start, label, path }: { start?: string; label: string; path: string }) {
  if (!start) return <span className="size-11" />;
  return (
    <Link href={weekHref(start)} aria-label={label} className={ICON_BUTTON}>
      <svg
        aria-hidden="true"
        className="size-5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={path} />
      </svg>
    </Link>
  );
}
