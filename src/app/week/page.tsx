import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";

import { addRun, deleteRun, moveRunTo, restoreRun, setLiftDay } from "@/app/week/actions";
import { AskClaude } from "@/components/AskClaude";
import { Arrow, Chevron } from "@/components/Chevron";
import { FOCUS_RING, PLAIN_ICON_BUTTON, ROW_LINK, TEXT_BUTTON } from "@/components/iconButton";
import { WeekChart } from "@/components/charts/WeekChart";
import { HeroFigure, HeroWords } from "@/components/Hero";
import { NoPlan } from "@/components/NoPlan";
import { PAGE, PagePlaceholder, Sheet, Top } from "@/components/Page";
import { WeekDayRow } from "@/components/WeekDayRow";
import { WeekDays } from "@/components/WeekDays";
import { activitiesBetween } from "@/lib/activities";
import { planFindings } from "@/lib/changes";
import { deletedRuns } from "@/lib/editdays";
import { dist, distance, METRES, paceIn, perUnit, runLabel, runTime, shortDate, targetText, weekProgress, weeksAway, type Prefs } from "@/lib/format";
import { LIFT_NAMES, liftKind } from "@/lib/lifts";
import { canDelete, canMove, currentPlan } from "@/lib/moves";
import { connectorUrls } from "@/lib/oauth";
import { localDate } from "@/lib/plan";
import { ADD_TYPES, newRun } from "@/lib/rundays";
import { verifySession } from "@/lib/session";
import { addDays, chartWeeks, dayParam, mondayOf, neighbourWeeks, weekBounds, weekOf, type Week } from "@/lib/week";

export default function WeekPage({ searchParams }: PageProps<"/week">) {
  return (
    <main className={PAGE}>
      <Suspense fallback={<PagePlaceholder />}>
        <ShownWeek searchParams={searchParams} />
      </Suspense>
    </main>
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
  if (!plan) return <NoPlan title="Week" />;
  const day = dayParam(param) ?? today;
  const bounds = weekBounds(plan, day);
  const start = bounds?.start ?? mondayOf(day);
  // The whole plan's runs: the chart looks back over weeks.
  const activities = activitiesBetween(user.id, plan.weeks[0].start, addDays(plan.weeks[plan.weeks.length - 1].start, 6));
  const week = bounds && weekOf(plan, activities, today, day);
  const thisWeek = weekBounds(plan, today)?.start ?? mondayOf(today);
  const { prev, next } = neighbourWeeks(plan, start);
  const last = plan.weeks[plan.weeks.length - 1].index;
  const { units } = user.prefs;
  const deleted = deletedRuns(user.id, today);

  return (
    <>
      <Top
        narrow
        bar={
          <div className="-mx-3 flex flex-1 items-center gap-2">
            <PageLink start={prev} label="Previous week" />
            <p className="flex-1 text-center font-medium">
              {shortDate(start)} to {shortDate(addDays(start, 6))}
              {start !== thisWeek && <span className="font-normal text-muted">, {weeksAway(start, thisWeek).toLowerCase()}</span>}
            </p>
            <PageLink start={next} label="Next week" next />
          </div>
        }
      >
        {week ? (
          <Summary week={week} last={last} today={today} thisWeek={thisWeek} prefs={user.prefs}>
            <WeekChart
              key={week.start}
              weeks={chartWeeks(plan, activities, week.start, thisWeek).map(({ distance_m, ...w }) => ({ ...w, value: distance_m / METRES[units] }))}
              shown={week.start}
              thisWeek={thisWeek}
              units={units}
            />
          </Summary>
        ) : (
          <HeroWords
            over="Week"
            title="No plan this week"
            details={[`The plan runs ${shortDate(plan.weeks[0].start)} to ${shortDate(plan.race.date)}.`]}
          >
            {start !== thisWeek && <BackToThisWeek />}
          </HeroWords>
        )}
      </Top>

      <Sheet narrow>
        {week && (
          <>
            <PlanWarnings userId={user.id} week={week} today={today} />
            <WeekDays
              key={week.start}
              days={week.days.map((d) => ({
                date: d.date,
                today: d.date === today,
                row: <WeekDayRow day={d} isToday={d.date === today} prefs={user.prefs} />,
                grip: d.runs.length > 0 && canMove(plan, d.runs[0], d.recorded > 0) ? <Grip date={d.date} /> : undefined,
                canAdd: d.date >= today && d.runs.length === 0 && d.recorded === 0,
                canDelete: d.runs.length > 0 && canDelete(plan, d.runs[0], d.recorded > 0),
                choices: ADD_TYPES.map((type) => {
                  const { distance_m, duration_s } = newRun(plan, type, d.date);
                  return {
                    type,
                    label: type.charAt(0).toUpperCase() + type.slice(1),
                    length: { distance_m, duration_s, byTime: user.prefs.measure === "time", units },
                  };
                }),
                deleted: deleted.has(d.date) ? runLabel(deleted.get(d.date)!).toLowerCase() : undefined,
                lift: d.lifts[0] && (liftKind(d.lifts[0].name) ?? d.lifts[0].name),
              }))}
              names={LIFT_NAMES}
              moveAction={moveRunTo}
              liftAction={setLiftDay}
              addAction={addRun}
              deleteAction={deleteRun}
              restoreAction={restoreRun}
            />
            {connectorUrls() && (
              <AskClaude
                question={`Using Cadent, look at my training week of ${week.start}. How is it going, and should I change anything in it?`}
              />
            )}
          </>
        )}
      </Sheet>
    </>
  );
}

/** One line when the safety rules have something to say about this week's runs, opening Plan check. */
function PlanWarnings({ userId, week, today }: { userId: string; week: Week; today: string }) {
  const findings = planFindings(userId, today)?.filter((f) => week.start <= f.day && f.day <= week.end) ?? [];
  if (findings.length === 0) return null;
  const errors = findings.some((f) => f.severity === "error");
  return (
    <Link
      href="/check"
      className={`flex min-h-13 items-center gap-2 rounded-card px-4 text-sm font-medium active:opacity-80 ${FOCUS_RING} ${errors ? "bg-warning-soft text-warning" : "bg-off-plan-soft text-off-plan"}`}
    >
      <span className="flex-1">{findings.length === 1 ? "1 safety note" : `${findings.length} safety notes`} on this week</span>
      <Chevron />
    </Link>
  );
}

/** The week's distance against the plan, its time, runs and lifts beneath, and the weeks around it (`children`). */
function Summary({
  week,
  last,
  today,
  thisWeek,
  prefs,
  children,
}: {
  week: Week;
  last: number;
  today: string;
  thisWeek: string;
  prefs: Prefs;
  children: ReactNode;
}) {
  const { units } = prefs;
  const future = week.start > today;
  const longest = week.days.flatMap((d) => d.runs).find((r) => r.type === "long");
  const of = (done: number, planned: number, noun: string) => planned > 0 && `${future ? "" : `${done} of `}${planned} ${noun}${planned === 1 ? "" : "s"}`;

  return (
    <HeroFigure
      title={`Week ${week.index} of ${last}`}
      aside={week.start !== thisWeek && <BackToThisWeek />}
      value={dist(future ? week.planned_m : week.actual_m, units)}
      unit={units}
      backup={future ? "planned" : `of ${distance(week.planned_m, units)}`}
      line={future ? `${runTime(week.planned_s)} of running` : `${runTime(week.duration_s)} of ${runTime(week.planned_s)}`}
      details={[
        [of(week.runs_done, week.runs_planned, "run"), of(week.lifts_done, week.lifts_planned, "lift")].filter(Boolean).join(", "),
        future && longest && `Long run ${targetText(longest, prefs)}`,
        week.pace_s_per_km !== null && `${paceIn(week.pace_s_per_km, units)} ${perUnit(units)} average`,
        // How a finished week came out, by the distance above.
        week.end < today && weekProgress(week, today, { units, measure: "distance" }),
        week.cutback && "Cutback week",
      ]}
    >
      {children}
    </HeroFigure>
  );
}

function BackToThisWeek() {
  return (
    <Link href="/week" className={`-my-3 -mr-3 ml-auto ${TEXT_BUTTON}`}>
      Back to this week
    </Link>
  );
}

/** Previous or next week, or an empty space of the same size at the ends of the plan. */
function PageLink({ start, label, next }: { start?: string; label: string; next?: boolean }) {
  if (!start) return <span className="size-11" />;
  return (
    <Link href={weekHref(start)} aria-label={label} className={PLAIN_ICON_BUTTON}>
      <Arrow next={next} />
    </Link>
  );
}

/** A run's drag handle. Tapped, or with the keyboard, it opens the run's day picker instead. */
function Grip({ date }: { date: string }) {
  return (
    <Link
      href={`/run/${date}?from=week#edit`}
      data-drag={date}
      aria-label={`Move the run on ${shortDate(date)}`}
      className={`flex w-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-card text-quiet active:cursor-grabbing ${ROW_LINK}`}
    >
      <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="currentColor">
        <circle cx="9" cy="6" r="1.6" />
        <circle cx="15" cy="6" r="1.6" />
        <circle cx="9" cy="12" r="1.6" />
        <circle cx="15" cy="12" r="1.6" />
        <circle cx="9" cy="18" r="1.6" />
        <circle cx="15" cy="18" r="1.6" />
      </svg>
    </Link>
  );
}
