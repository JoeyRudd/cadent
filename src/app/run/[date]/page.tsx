import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { AskClaude } from "@/components/AskClaude";
import { CheckIn } from "@/components/CheckIn";
import { EditRun, type EditDay } from "@/components/EditRun";
import { Figure } from "@/components/Figure";
import { HeroFigure, HeroWords, type Tone } from "@/components/Hero";
import { Page, Sheet, Top } from "@/components/Page";
import { Session, UpNext } from "@/components/Planned";
import { toHold } from "@/components/RunCard";
import { ROW_LINK } from "@/components/iconButton";
import { LoadingRun } from "@/components/Loading";
import { NoPlan } from "@/components/NoPlan";
import { RouteMap } from "@/components/RouteMap";
import { RunData } from "@/components/RunData";
import { RunShoes } from "@/components/RunShoes";
import { activitiesBetween, dayDetails, dayRoutes, type Activity, type Details, type Route } from "@/lib/activities";
import {
  changedNote,
  clock,
  dayLabel,
  dist,
  distance,
  headline,
  paceIn,
  paceTarget,
  perUnit,
  runTime,
  runLabel,
  shortDayLabel,
  target,
  zoneLabel,
  type Prefs,
  type Units,
} from "@/lib/format";
import { checkInOn } from "@/lib/checkins";
import { checkDelete } from "@/lib/editdays";
import { canMove, currentPlan, moveChoices, moveWarnings, warningsIfMoved } from "@/lib/moves";
import { connectorUrls } from "@/lib/oauth";
import { isDay, localDate, nextRun, runOn, sessionsOn, type Plan, type Run } from "@/lib/plan";
import { runDetail, runStats, type Recorded, type RunDetail } from "@/lib/run";
import { verifySession } from "@/lib/session";
import { shoeKind } from "@/lib/shoekinds";
import { shoeFor, shoesOf } from "@/lib/shoes";
import { addDays, isRun, mondayOf, weekBounds } from "@/lib/week";

import { deleteRunFor, saveCheckInFor, saveRunFor } from "./actions";

export default function RunPage({ params, searchParams }: PageProps<"/run/[date]">) {
  return (
    <Page>
      <Suspense fallback={<LoadingRun />}>
        <Detail params={params} searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

// Reads the clock and the database, so it renders per request instead of at build time.
async function Detail({
  params,
  searchParams,
}: {
  params: Promise<{ date: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { date } = await params;
  const { from } = await searchParams;
  if (!isDay(date)) notFound();
  await connection();
  const user = await verifySession();
  const today = localDate(new Date(), user.timeZone);
  const moved = currentPlan(user.id, today);
  if (!moved) return <NoPlan title={shortDayLabel(date)} />;
  const activities = dayActivities(user.id, date);
  const detail = runDetail(moved, activities, date, today);
  const { run, planned_m, planned_s, byTime, recorded, status } = detail;
  const { units } = user.prefs;
  // A day that goes by time is judged on time (statusOf), so its gap is in minutes. From the figures as
  // shown, so "5.2 km" against "5.0" always reads "+0.2".
  let gap = 0;
  let gapText = "";
  if (byTime) {
    if (recorded) gap = Math.round(recorded.duration_s / 60) - Math.round(planned_s / 60);
    gapText = `${Math.abs(gap)} min`;
  } else {
    if (run && recorded) gap = Number(dist(recorded.distance_m, units)) - Number(dist(planned_m, units));
    gapText = `${Math.abs(gap).toFixed(1)} ${units}`;
  }
  const outcome = verdict(detail, gapText, units);
  // Back goes to the week it was opened from, otherwise to Today. This week is the Week tab itself, where it was left.
  const weekStart = (day: string) => weekBounds(moved, day)?.start ?? mondayOf(day);
  const back = from !== "week" ? "/" : weekStart(date) === weekStart(today) ? "/week" : `/week?start=${weekStart(date)}`;

  // A run still to do, or done, can have its planned length changed, but not a skipped one; any run that can move (a skipped one, or one moved and
  // then run, to move back) can go to another day.
  const lengthens = run && (recorded || date >= today);
  const movable = run && canMove(moved, run, !!recorded);
  const deletion = run && !recorded ? checkDelete(user.id, date, today) : undefined;
  const edit = run && (lengthens || movable) && (
    <EditRun
      action={saveRunFor.bind(null, date, run.planned_date ?? date)}
      length={
        lengthens
          ? {
              distance_m: run.distance_m,
              duration_s: run.duration_s,
              planned_distance_m: run.planned_distance_m,
              byTime: user.prefs.measure === "time",
              units,
            }
          : undefined
      }
      move={movable ? { days: moveDays(user.id, run, today, user.prefs), current: date, today, plannedOn: run.added ? undefined : run.planned_date } : undefined}
      remove={deletion && "warnings" in deletion ? { action: deleteRunFor.bind(null, date), warnings: deletion.warnings } : undefined}
    />
  );
  const after = run && !recorded ? nextRun(moved, date) : undefined;
  const lift = sessionsOn(moved, date).find((s) => s.kind === "lift");
  // "Run 2 of 4": where it comes in its week.
  const runs = moved.weeks.find((w) => run && w.sessions.includes(run))?.sessions.filter((s) => s.kind === "run") ?? [];
  const aside = run && `Run ${runs.indexOf(run) + 1} of ${runs.length}`;
  const top = { narrow: true, back: { href: back, label: "Back" }, title: dayLabel(date), aside };
  const claude = connectorUrls() && (run || recorded) && (
    <AskClaude
      question={
        recorded
          ? `Using Cadent, how did my run on ${date} go? Compare it with the plan, my splits, heart rate and sleep.`
          : `Using Cadent, look at my ${run ? runLabel(run).toLowerCase() : ""} run on ${date}. Am I ready for it, or should I change it?`
      }
    />
  );

  const shoes = savedShoesOn(user.id, moved, date, today);
  // Keyed so another day's run starts its sheet afresh.
  const runShoes = shoes && <RunShoes key={`shoes ${date}`} date={date} {...shoes} runs={shoeKind(run?.type).runs} units={units} />;

  if (recorded) {
    const watch = detailsOn(user.id, activities);
    const routes = routesOn(user.id, activities);
    const timed = run?.duration_s !== undefined ? recorded : { distance_m: recorded.distance_m };
    const { value, unit } = headline(timed, user.prefs);
    return (
      <>
        <Top {...top}>
          <HeroFigure
            title={run ? `${runLabel(run)}${status === "upcoming" ? "" : ", done"}` : "Run"}
            value={value}
            unit={unit}
            backup={unit === units ? clock(recorded.duration_s) : distance(recorded.distance_m, units)}
            line={outcome.title}
            tone={outcome.tone}
            details={[outcome.body, run && `The plan was ${byTime ? `${runTime(planned_s)}, about ` : ""}${distance(planned_m, units)}.`, run && changedNote(run, units)]}
          >
            {edit}
          </HeroFigure>
        </Top>
        <Sheet narrow>
          {routes.length > 0 && <RouteMap key={`route ${date}`} routes={routes} title={run ? runLabel(run) : "Run"} summary={runSummary(recorded, units)} />}
          <Figures detail={detail} recorded={recorded} watch={watch} units={units} />
          {runShoes}
          <CheckIn key={date} action={saveCheckInFor.bind(null, date)} saved={savedCheckIn(user.id, date)} />
          <RunData details={watch} plan={moved} run={run} recorded={recorded} units={units} />
          {claude}
        </Sheet>
      </>
    );
  }

  if (!run) {
    return (
      <>
        <Top {...top}>
          <HeroWords over={shortDayLabel(date)} title={outcome.title} details={[outcome.body]} />
        </Top>
        <Sheet narrow>{lift && <p className="text-lg font-semibold">{lift.name} lift</p>}</Sheet>
      </>
    );
  }

  const hold = toHold(run, moved, units);
  return (
    <>
      <Top {...top}>
        <HeroFigure
          title={runLabel(run)}
          {...target(run, user.prefs)}
          {...(status === "missed" ? { line: outcome.title, tone: outcome.tone, details: [outcome.body] } : { line: hold.key, details: [...hold.notes, changedNote(run, units)] })}
        >
          {edit}
        </HeroFigure>
      </Top>
      <Sheet narrow>
        <Session run={run} lift={lift} plan={moved} prefs={user.prefs} />
        {date >= today && runShoes}
        {after && <UpNext run={after} prefs={user.prefs} className={ROW_LINK} />}
        {claude}
      </Sheet>
    </>
  );
}

/** The finished run's figures against the plan's, with what the watch adds. */
function Figures({
  detail: { run, zone, hr, pace },
  recorded,
  watch,
  units,
}: {
  detail: RunDetail;
  recorded: Recorded;
  watch?: Details;
  units: Units;
}) {
  const stats = watch ? runStats(watch) : {};
  return (
    <section aria-label="Figures" className="grid grid-cols-3 gap-x-2 gap-y-5">
      <Figure
        value={recorded.pace_s_per_km === null ? null : paceIn(recorded.pace_s_per_km, units)}
        unit={perUnit(units)}
        label={pace ? { fast: "Pace, faster", on: "Pace, on target", slow: "Pace, slower" }[pace] : "Pace, average"}
        off={pace !== undefined && pace !== "on"}
        plan={run?.pace_s_per_km !== undefined ? `Plan ${paceTarget(run.pace_s_per_km, units)}` : undefined}
      />
      <Figure
        value={recorded.avg_hr}
        unit="bpm"
        label={hr ? { below: "Heart, below zone", in: "Heart, in zone", above: "Heart, above zone" }[hr] : "Heart, average"}
        off={hr !== undefined && hr !== "in"}
        plan={run?.zone && zone && `${zoneLabel(run.zone)}, ${zone[0]}-${zone[1]}`}
      />
      {stats.climb_m !== undefined && <Figure value={stats.climb_m} unit="m" label="Climb, total" />}
      {stats.max_hr !== undefined && <Figure value={stats.max_hr} unit="bpm" label="Heart, highest" />}
      {stats.cadence_spm !== undefined && <Figure value={stats.cadence_spm} unit="spm" label="Cadence" />}
    </section>
  );
}

/** That day's runs. A database error shows the plan alone rather than failing the page. */
function dayActivities(userId: string, date: string) {
  try {
    return activitiesBetween(userId, date, date);
  } catch (error) {
    console.error("Couldn't read activities", error);
    return [];
  }
}

/** The day's runs' laps and samples as one run. A database error shows the run without them. */
function detailsOn(userId: string, activities: Activity[]): Details | undefined {
  try {
    return dayDetails(userId, activities);
  } catch (error) {
    console.error("Couldn't read run details", error);
    return undefined;
  }
}

/** Where the day's runs went. A database error leaves the map out rather than failing the page. */
function routesOn(userId: string, activities: Activity[]): Route[] {
  try {
    return dayRoutes(userId, activities);
  } catch (error) {
    console.error("Couldn't read the route", error);
    return [];
  }
}

/** "6.6 km, 38:43, 5:52 /km", under the full-screen map. */
function runSummary({ distance_m, duration_s, pace_s_per_km }: Recorded, units: Units): string {
  const parts = [distance(distance_m, units), clock(duration_s)];
  if (pace_s_per_km !== null) parts.push(`${paceIn(pace_s_per_km, units)} ${perUnit(units)}`);
  return parts.join(", ");
}

/**
 * The days `run` can go to, for the edit sheet: its week and the weeks either side, leaving out weeks already
 * gone. Moves are saved on top of the plan as the runner placed it, without the runs Cadent lined up, so
 * that's what's checked.
 */
function moveDays(userId: string, run: Run, today: string, prefs: Prefs): EditDay[] {
  const { date } = run;
  const placed = currentPlan(userId);
  const week = placed && weekBounds(placed, date);
  if (!week) return [];
  // Days Garmin recorded a run on: a run there is done, so it can't swap.
  const ran = activitiesBetween(userId, addDays(week.start, -7), addDays(week.end, 7)).filter(isRun);
  const first = date < today ? date : today;
  return moveChoices(placed, date, new Set(ran.map((a) => a.date)))
    .filter((w) => addDays(w.start, 6) >= first)
    .flatMap((w) => w.days)
    .map((day) => {
      const on = runOn(placed, day.date);
      return {
        ...day,
        figure: on && (on.type === "race" ? "Race" : shortAmount(on, prefs)),
        warnings: day.date === date ? moveWarnings(placed, date) : day.blocked ? [] : warningsIfMoved(placed, date, day.date),
      };
    });
}

/** A run's amount as a bare number: "120" minutes, or "8.0" by distance. */
function shortAmount(run: Run, { measure, units }: Prefs): string {
  return measure === "time" && run.duration_s !== undefined ? String(Math.round(run.duration_s / 60)) : dist(run.distance_m, units);
}

/** The user's pairs and the one for the day's run. A database error leaves the shoes out rather than failing the page. */
function savedShoesOn(userId: string, plan: Plan, date: string, today: string) {
  try {
    const saved = shoesOf(userId, plan, today);
    const { shoe, picked } = shoeFor(saved, plan, date);
    return { shoes: saved.worn, worn: shoe?.id, picked };
  } catch (error) {
    console.error("Couldn't read shoes", error);
    return undefined;
  }
}

/** The check-in already saved for the day. A database error shows an empty form rather than failing the page. */
function savedCheckIn(userId: string, date: string) {
  try {
    return checkInOn(userId, date);
  } catch (error) {
    console.error("Couldn't read check-in", error);
    return undefined;
  }
}

/** The headline: plainly on plan, or gently how it differed. `gap` is the distance off plan, as shown. */
function verdict(
  { run, planned_m, planned_s, byTime, recorded, status, hr }: RunDetail,
  gap: string,
  units: Units,
): { tone: Tone; title: string; body: string } {
  const zone = run?.zone ? zoneLabel(run.zone) : "";
  const word = hr === "above" ? "above" : hr === "below" ? "under" : undefined;
  const hrNote = word ? ` Average heart rate was ${word} ${zone}.` : "";
  const on = byTime ? "On time" : "On distance";

  switch (status) {
    case "rest":
      return { tone: "plain", title: "Rest day", body: "Nothing planned. Enjoy it." };
    case "upcoming":
      // Shown only once part of it has synced: before that, the page shows the plan instead of a verdict.
      return {
        tone: "plain",
        title: "Under way",
        body: !recorded
          ? ""
          : byTime
            ? `${runTime(recorded.duration_s)} of ${runTime(planned_s)} so far.`
            : `${dist(recorded.distance_m, units)} of ${distance(planned_m, units)} so far.`,
      };
    case "missed":
      return { tone: "off", title: "Not recorded", body: "No run synced for this day. Skipped is fine." };
    case "extra":
      return { tone: "off", title: "Bonus run", body: "Not in the plan. Keep the next one easy." };
    case "short":
      return { tone: "off", title: "A bit short", body: `${gap} short, that's fine.${hrNote}` };
    case "over":
      return { tone: "off", title: "A bit long", body: `${gap} over, keep the next one easy.${hrNote}` };
  }
  if (hr === "above") return { tone: "off", title: "Heart rate ran high", body: `${on}.${hrNote} Ease the pace next time.` };
  if (hr === "below") return { tone: "off", title: "Easier than planned", body: `${on}.${hrNote}` };
  const body = hr === "in" ? `${on}, and your average heart rate was in ${zone}.` : `${on}.`;
  return { tone: "on", title: "Right on plan", body };
}
