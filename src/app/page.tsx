import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { HeroWords } from "@/components/Hero";
import { LoadingToday } from "@/components/Loading";
import { NoPlan } from "@/components/NoPlan";
import { Page, Sheet, Top } from "@/components/Page";
import { Readiness } from "@/components/Readiness";
import { RunCard } from "@/components/RunCard";
import { SyncButton } from "@/components/SyncButton";
import { WeekStrip } from "@/components/WeekStrip";
import { RAISED_BUTTON } from "@/components/iconButton";
import { UpNext } from "@/components/Planned";
import { activitiesBetween, type Activity } from "@/lib/activities";
import {
  ago,
  dayLabel,
  distance,
  runLabel,
  shortDayLabel,
  target,
  targetText,
  timeAndPace,
  zoneLabel,
  type Prefs,
} from "@/lib/format";
import { currentPlan } from "@/lib/moves";
import { DEEPER } from "@/lib/navigation";
import { localDate, nextRun, sessionsOn, type Lift, type Plan, type Run } from "@/lib/plan";
import { verifySession } from "@/lib/session";
import { lastSynced } from "@/lib/sync";
import { addDays, weekOf, type WeekDay } from "@/lib/week";
import { readinessOn, wellnessBetween } from "@/lib/wellness";

export default function Home() {
  return (
    <Page>
      <Suspense fallback={<LoadingToday />}>
        <Today />
      </Suspense>
    </Page>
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
  if (!plan) return <NoPlan title={dayLabel(day)} />;
  const sessions = sessionsOn(plan, day);
  const lift = sessions.find((s): s is Lift => s.kind === "lift");
  const activities = recentActivities(user.id, day);
  const week = activities && weekOf(plan, activities, day);
  const today = week?.days.find((d) => d.date === day);
  const readiness = lastNight(user.id, day);
  const synced = lastSynced(user.id);

  const toRace = Math.round((new Date(plan.race.date).getTime() - new Date(day).getTime()) / (24 * 3600 * 1000));

  return (
    <>
      <Top title={dayLabel(day)} aside={toRace >= 0 && (toRace === 0 ? "Race day" : `${toRace} ${toRace === 1 ? "day" : "days"} to race`)}>
        <Hero
          plan={plan}
          day={day}
          run={sessions.find((s): s is Run => s.kind === "run")}
          lift={lift}
          done={today && today.recorded > 0 ? today : undefined}
          lifted={(today?.lifted ?? 0) > 0}
          prefs={prefs}
        />
      </Top>

      <Sheet className="md:grid-cols-2 md:items-start md:gap-12">
        {readiness && <Readiness readiness={readiness} />}
        {week && <WeekStrip week={week} today={day} prefs={prefs} />}
        <div className="flex items-center justify-between gap-3 md:col-span-2">
          <p className="text-sm text-muted">{synced ? `Synced ${ago(synced, now)}` : "Not synced with Garmin yet"}</p>
          <SyncButton />
        </div>
      </Sheet>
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
      <RunCard run={run} plan={plan} lift={lift} lifted={lifted} done={done} prefs={prefs}>
        {done && next && <UpNext run={next} prefs={prefs} />}
      </RunCard>
    );
  }

  const tomorrow = next?.date === addDays(day, 1);
  return (
    <HeroWords
      over="Today"
      title={done ? "Bonus run" : lift ? "Strength day" : "Rest day"}
      line={next && `${tomorrow ? "Tomorrow" : shortDayLabel(next.date)}: ${runLabel(next)}, ${targetText(next, prefs)}`}
      details={[
        next && nextDetails(next, sessionsOn(plan, next.date).find((s) => s.kind === "lift"), prefs),
        done && `Today: ${distance(done.actual_m, prefs.units)}, ${timeAndPace(done.duration_s, done.pace_s_per_km, prefs.units)}`,
        (lift || lifted) && `Today: ${lift ? `${lift.name} lift` : "bonus lift"}${lifted ? " done" : ""}`,
      ]}
    >
      {next && (
        <Link href={`/run/${next.date}`} transitionTypes={DEEPER} className={RAISED_BUTTON}>
          {tomorrow ? "See tomorrow’s run" : "See next run"}
        </Link>
      )}
    </HeroWords>
  );
}

/** What the next run asks for, on one line: "About 19.0 km, zone 2, full body lift after". */
function nextDetails(run: Run, lift: Lift | undefined, prefs: Prefs): string {
  const { backup } = target(run, prefs);
  const line = [backup, run.zone && zoneLabel(run.zone).toLowerCase(), lift && `${lift.name.toLowerCase()} lift${lift.after_run ? " after" : ""}`]
    .filter(Boolean)
    .join(", ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

function Message({ children }: { children: React.ReactNode }) {
  return <h1 className="text-lg font-semibold">{children}</h1>;
}
