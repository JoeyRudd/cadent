import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { AskClaude } from "@/components/AskClaude";
import { BackLink } from "@/components/BackLink";
import { Arrow } from "@/components/Chevron";
import { CheckIn } from "@/components/CheckIn";
import { EditRun } from "@/components/EditRun";
import { MoveRun } from "@/components/MoveRun";
import { Planned, UpNext } from "@/components/Planned";
import { ICON_BUTTON } from "@/components/iconButton";
import { NoPlan } from "@/components/NoPlan";
import { RunData } from "@/components/RunData";
import { Banner, Tile, type Tone } from "@/components/Tile";
import { activitiesBetween, dayDetails, type Activity, type Details } from "@/lib/activities";
import {
  changedNote,
  clock,
  dist,
  distance,
  paceIn,
  paceTarget,
  perUnit,
  runTime,
  runLabel,
  shortDayLabel,
  zoneLabel,
  type Units,
} from "@/lib/format";
import { checkInOn } from "@/lib/checkins";
import { canMove, currentPlan, moveChoices, moveWarnings } from "@/lib/moves";
import { connectorUrls } from "@/lib/oauth";
import { isDay, localDate, nextRun } from "@/lib/plan";
import { runDetail, type RunDetail } from "@/lib/run";
import { verifySession } from "@/lib/session";
import { addDays, isRun, mondayOf, weekBounds } from "@/lib/week";

import { changeRunFor, moveRunFor, saveCheckInFor } from "./actions";

export default function RunPage({ params, searchParams }: PageProps<"/run/[date]">) {
  return (
    <main className="mx-auto max-w-md px-5 py-7">
      <Suspense fallback={<DetailPlaceholder />}>
        <Detail params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/** Empty blocks the size of the header, banner, tiles and charts, so the page doesn't jump when the run streams in. */
function DetailPlaceholder() {
  return (
    <div aria-hidden="true">
      <div className="h-11" />
      <div className="mt-4 space-y-3">
        <div className="h-20 rounded-card bg-surface" />
        <div className="h-48" />
        <div className="h-64" />
      </div>
    </div>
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
  if (!moved) return <NoPlan />;
  const activities = dayActivities(user.id, date);
  const detail = runDetail(moved, activities, date, today);
  const { run, planned_m, planned_s, byTime, recorded, status, zone, hr } = detail;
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
  const banner = verdict(detail, gapText, units);
  const judged = status === "done" || status === "short" || status === "over";
  const gapPill = judged && { label: `${gap < 0 ? "-" : "+"}${gapText}`, onPlan: status === "done" };
  // Back goes to the week it was opened from, otherwise to Today.
  const back = from === "week" ? `/week?start=${weekBounds(moved, date)?.start ?? mondayOf(date)}` : "/";

  // A run still to do can be made longer or shorter; any run that can move (a skipped one, or one moved and
  // then run, to move back) can go to another day.
  const lengthens = run && !recorded && date >= today;
  const movable = run && canMove(moved, run, !!recorded);
  const edit = run && (lengthens || movable) && (
    <EditRun
      action={changeRunFor.bind(null, date, run.planned_date ?? date)}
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
    >
      {movable && (
        <MoveRun
          action={moveRunFor.bind(null, date)}
          weeks={moveWeeks(user.id, date)}
          current={date}
          today={today}
          plannedOn={run.planned_date}
          warnings={moveWarnings(moved, date)}
        />
      )}
    </EditRun>
  );
  const after = run && !recorded ? nextRun(moved, date) : undefined;

  return (
    <>
      <header className="flex items-center gap-3">
        <BackLink href={back} label="Back" className={ICON_BUTTON}>
          <Arrow />
        </BackLink>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">{run ? runLabel(run) : "Run"}</h1>
          <p className="text-sm text-muted">{shortDayLabel(date)}</p>
        </div>
        {edit}
      </header>

      <div className="mt-5 space-y-4">
        {/* Before a run the plan is the news; a banner only when there's something to say (skipped, rest, under way). */}
        {(recorded || !run || status === "missed") && <Banner {...banner} />}

        {run && !recorded && <Planned run={run} plan={moved} date={date} today={today} prefs={user.prefs} />}

        {recorded && (
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 px-1">
            <Tile
              label="Distance"
              value={dist(recorded.distance_m, units)}
              unit={units}
              plan={run && [`Plan ${byTime ? "~" : ""}${distance(planned_m, units)}`, changedNote(run, units)].filter(Boolean).join(". ")}
              pill={!byTime && gapPill}
            />
            <Tile
              label="Time"
              value={clock(recorded.duration_s)}
              plan={byTime ? `Plan ${runTime(planned_s)}` : undefined}
              pill={byTime && gapPill}
            />
            <Tile
              label="Pace"
              value={recorded.pace_s_per_km !== null ? paceIn(recorded.pace_s_per_km, units) : undefined}
              unit={perUnit(units)}
              plan={run?.pace_s_per_km !== undefined ? `Plan ${paceTarget(run.pace_s_per_km, units)}` : undefined}
              pill={
                detail.pace && {
                  label: { fast: "Faster", on: "On target", slow: "Slower" }[detail.pace],
                  onPlan: detail.pace === "on",
                }
              }
            />
            <Tile
              label="Avg heart rate"
              value={recorded.avg_hr !== null ? String(recorded.avg_hr) : undefined}
              unit="bpm"
              plan={run?.zone && zone && `Plan ${zoneLabel(run.zone)} · ${zone[0]}-${zone[1]}`}
              pill={hr && { label: { below: "Below zone", in: "In zone", above: "Above zone" }[hr], onPlan: hr === "in" }}
            />
          </div>
        )}

        {recorded && <CheckIn key={date} action={saveCheckInFor.bind(null, date)} saved={savedCheckIn(user.id, date)} />}

        {recorded && <RunData details={detailsOn(user.id, activities)} plan={moved} run={run} recorded={recorded} units={units} />}

        {after && <UpNext run={after} prefs={user.prefs} />}

        {connectorUrls() && (run || recorded) && (
          <AskClaude
            question={
              recorded
                ? `Using Cadent, how did my run on ${date} go? Compare it with the plan, my splits, heart rate and sleep.`
                : `Using Cadent, look at my ${run ? runLabel(run).toLowerCase() : ""} run on ${date}. Am I ready for it, or should I change it?`
            }
          />
        )}
      </div>
    </>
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

/**
 * The run's week and the weeks either side, for the move picker. Moves are saved on top of the plan as the
 * runner placed it, without the runs Cadent lined up, so that's what's checked.
 */
function moveWeeks(userId: string, date: string) {
  const placed = currentPlan(userId);
  const week = placed && weekBounds(placed, date);
  if (!week) return [];
  // Days Garmin recorded a run on: a run there is done, so it can't swap.
  const ran = activitiesBetween(userId, addDays(week.start, -7), addDays(week.end, 7)).filter(isRun);
  return moveChoices(placed, date, new Set(ran.map((a) => a.date)));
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
      // Shown only once part of it has synced: before that, the page shows the plan instead of a banner.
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
