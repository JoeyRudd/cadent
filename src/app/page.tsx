import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Chevron } from "@/components/Chevron";
import { NoPlan } from "@/components/NoPlan";
import { Readiness } from "@/components/Readiness";
import { RunCard } from "@/components/RunCard";
import { SyncButton } from "@/components/SyncButton";
import { WeekStrip } from "@/components/WeekStrip";
import { FOCUS_RING } from "@/components/iconButton";
import { activitiesBetween, type Activity } from "@/lib/activities";
import { ago, dayLabel, distance, runTypeLabel, targetText, timeAndPace, weekday, type Prefs } from "@/lib/format";
import { currentPlan } from "@/lib/moves";
import { localDate, nextRun, sessionsOn, type Lift, type Plan, type Run } from "@/lib/plan";
import { verifySession } from "@/lib/session";
import { lastSynced } from "@/lib/sync";
import { addDays, weekOf, type WeekDay } from "@/lib/week";
import { readinessOn, wellnessBetween } from "@/lib/wellness";

export default function Home() {
  return (
    <main className="mx-auto max-w-md px-5 py-7 md:max-w-3xl">
      <Suspense fallback={<TodayPlaceholder />}>
        <Today />
      </Suspense>
    </main>
  );
}

/** Empty blocks the size of the cards, so the page doesn't jump when Today streams in. */
function TodayPlaceholder() {
  return (
    <div aria-hidden="true">
      <div className="h-12" />
      <div className="mt-4 space-y-4 md:grid md:grid-cols-2 md:items-start md:gap-4 md:space-y-0">
        <div className="space-y-4">
          <div className="h-80 rounded-card bg-surface" />
          <div className="h-24 rounded-card bg-surface" />
        </div>
        <div className="h-64 rounded-card bg-surface" />
      </div>
    </div>
  );
}

// Reads the clock and the database, so it renders per request instead of at build time.
async function Today() {
  await connection();
  const user = await verifySession();
  const { prefs } = user;
  const now = new Date();
  const day = localDate(now, user.timeZone);
  const plan = currentPlan(user.id, day);
  if (!plan) return <NoPlan />;
  const sessions = sessionsOn(plan, day);
  const lift = sessions.find((s): s is Lift => s.kind === "lift");
  const activities = recentActivities(user.id, day);
  const week = activities && weekOf(plan, activities, day);
  const today = week?.days.find((d) => d.date === day);
  const readiness = lastNight(user.id, day);
  const synced = lastSynced(user.id);

  return (
    <>
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">{dayLabel(day)}</h1>
          <p className="text-sm text-muted">{synced ? `Synced ${ago(synced, now)}` : "Not synced with Garmin yet"}</p>
        </div>
        <SyncButton />
      </header>

      <div className="mt-4 space-y-4 md:grid md:grid-cols-2 md:items-start md:gap-4 md:space-y-0">
        <div className="space-y-4">
          <Hero
            plan={plan}
            day={day}
            run={sessions.find((s): s is Run => s.kind === "run")}
            lift={lift}
            done={today && today.recorded > 0 ? today : undefined}
            lifted={(today?.lifted ?? 0) > 0}
            prefs={prefs}
          />
          {readiness && <Readiness readiness={readiness} />}
        </div>
        {week && <WeekStrip week={week} today={day} prefs={prefs} />}
      </div>
    </>
  );
}

/** The last two weeks of activities, enough for this week. A database error hides those cards rather than today's run. */
function recentActivities(userId: string, day: string): Activity[] | undefined {
  try {
    return activitiesBetween(userId, addDays(day, -13), day);
  } catch (error) {
    console.error("Couldn't read activities", error);
    return undefined;
  }
}

/** Last night's wellness against the week before. A database error hides the card. */
function lastNight(userId: string, day: string) {
  try {
    return readinessOn(wellnessBetween(userId, addDays(day, -7), day), day);
  } catch (error) {
    console.error("Couldn't read wellness", error);
    return undefined;
  }
}

/** Which run of its week `run` is, in the order the plan has them: "Run 3 of 4". */
function runNumber(plan: Plan, run: Run): string | undefined {
  const week = plan.weeks.find((w) => w.sessions.includes(run));
  const runs = week?.sessions.filter((s) => s.kind === "run") ?? [];
  return runs.length > 1 ? `Run ${runs.indexOf(run) + 1} of ${runs.length}` : undefined;
}

function Hero({
  plan,
  day,
  run,
  lift,
  done,
  lifted,
  prefs,
}: {
  plan: Plan;
  day: string;
  run: Run | undefined;
  lift: Lift | undefined;
  done?: WeekDay;
  lifted: boolean;
  prefs: Prefs;
}) {
  const start = plan.weeks[0].start;
  if (day < start) return <Message>Plan starts {dayLabel(start)}.</Message>;
  if (day > plan.race.date) return <Message>Plan complete. Well run.</Message>;
  const next = nextRun(plan, day);
  if (run) {
    return (
      <RunCard run={run} zones={plan.zones} number={runNumber(plan, run)} lift={lift} lifted={lifted} done={done} prefs={prefs}>
        {done && next && <UpNext run={next} prefs={prefs} className="bg-surface" />}
      </RunCard>
    );
  }

  return (
    <section className="flex flex-col gap-4 rounded-card bg-surface p-5.5">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold uppercase tracking-wider text-muted">Today</p>
        <p className="text-4xl font-bold tracking-tight">{done ? "Bonus run" : lift ? "Strength day" : "Rest day"}</p>
        {done && (
          <p className="text-muted">
            {distance(done.actual_m, prefs.units)}, {timeAndPace(done.duration_s, done.pace_s_per_km, prefs.units)}
          </p>
        )}
        {!done && !lift && !lifted && <p className="text-muted">No run planned. Recovery is part of the plan.</p>}
        {lift && (
          <p className="text-muted">
            Lift: {lift.name}
            {lifted && " · done"}
          </p>
        )}
        {!lift && lifted && <p className="text-muted">Bonus lift done</p>}
      </div>
      {next && <UpNext run={next} prefs={prefs} className="bg-accent-soft" />}
    </section>
  );
}

/** The next run as a card that opens it; `className` sets a background that stands out from the card it's on. */
function UpNext({ run, prefs, className }: { run: Run; prefs: Prefs; className: string }) {
  return (
    <Link
      href={`/run/${run.date}`}
      className={`flex min-h-14 items-center gap-3 rounded-button px-4 py-3 text-accent-ink active:opacity-80 ${FOCUS_RING} ${className}`}
    >
      <span className="flex-1">
        <span className="block text-xs font-semibold uppercase tracking-wider">Up next · {weekday(run.date)}</span>
        <span className="block font-semibold text-ink">
          {runTypeLabel(run.type)} {targetText(run, prefs)}
        </span>
      </span>
      <Chevron />
    </Link>
  );
}

function Message({ children }: { children: React.ReactNode }) {
  return <p className="rounded-card bg-surface p-6 text-muted">{children}</p>;
}
