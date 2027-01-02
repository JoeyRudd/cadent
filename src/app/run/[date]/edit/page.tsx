import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { LoadingEditor } from "@/components/Loading";
import { NoPlan } from "@/components/NoPlan";
import { Page } from "@/components/Page";
import { RunEditor, type EditDay } from "@/components/RunEditor";
import { activitiesBetween } from "@/lib/activities";
import { checkDelete } from "@/lib/editdays";
import { editableRun } from "@/lib/editworkout";
import { dist, shortDayLabel, type Prefs } from "@/lib/format";
import { canMove, currentPlan, moveChoices, moveWarnings, warningsIfMoved } from "@/lib/moves";
import { isDay, localDate, runOn, type Run } from "@/lib/plan";
import { shapes } from "@/lib/rundays";
import { verifySession } from "@/lib/session";
import { usualPace } from "@/lib/shoes";
import { sameKey } from "@/lib/stepedit";
import { pacesFor } from "@/lib/steps";
import { addDays, isRun, mondayOf, weekBounds } from "@/lib/week";

import { addRunFor, checkEditFor, deleteRunFor, resetRunFor, saveEditFor } from "../actions";

export default function EditRunPage({ params, searchParams }: PageProps<"/run/[date]/edit">) {
  return (
    <Page>
      <Suspense fallback={<LoadingEditor />}>
        <Editor params={params} searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

// The editor for the day's run, or for a new one on a day without. Renders per request, like the run's page.
async function Editor({ params, searchParams }: Pick<PageProps<"/run/[date]/edit">, "params" | "searchParams">) {
  const { date } = await params;
  const { from } = await searchParams;
  if (!isDay(date)) notFound();
  await connection();
  const user = await verifySession();
  const today = localDate(new Date(), user.timeZone);
  const plan = currentPlan(user.id, today);
  if (!plan) return <NoPlan title={shortDayLabel(date)} />;
  const recorded = activitiesBetween(user.id, date, date).some(isRun);
  const query = from === "week" ? "?from=week" : "";
  const shared = {
    date,
    prefs: user.prefs,
    query,
    check: checkEditFor.bind(null, date),
    save: saveEditFor.bind(null, date),
    add: addRunFor.bind(null, date),
  };

  const editable = editableRun(user.id, date, today);
  if (!editable) {
    if (recorded || date < today || !weekBounds(plan, date)) notFound();
    const paces = pacesFor(plan, usualPace(user.id, today));
    const week = mondayOf(date);
    return <RunEditor key={`new ${date}`} {...shared} back={week === mondayOf(today) ? "/week" : `/week?start=${week}`} from={{ shapes: shapes(plan, date, paces) }} paces={paces} />;
  }

  const { run, blocks, paces, later } = editable;
  const onlyMoves = !recorded && date < today;
  const movable = canMove(plan, run, recorded);
  if (onlyMoves && !movable) notFound();
  const deletion = recorded ? undefined : checkDelete(user.id, date, today);
  const { type, distance_m, duration_s, zone, pace_s_per_km, extras } = run;
  // Without the fields it doesn't have: what's sent back is compared with this.
  const workout = { type, distance_m, duration_s, zone, pace_s_per_km, extras, ...(blocks.length > 0 && { blocks }) };
  const isReset = !run.added && (run.edited || run.planned_distance_m !== undefined);
  return (
    <RunEditor
      // Afresh once what's saved changes, as after a save or an undo.
      key={`${date} ${sameKey(workout)}`}
      {...shared}
      back={`/run/${date}${query}`}
      from={{ workout }}
      paces={paces}
      onlyMoves={onlyMoves}
      keepsType={recorded || run.type === "race"}
      later={later}
      move={movable ? { days: moveDays(user.id, run, today, user.prefs), current: date, today, plannedOn: run.added ? undefined : run.planned_date } : undefined}
      reset={isReset && !onlyMoves ? resetRunFor.bind(null, date) : undefined}
      remove={deletion && "warnings" in deletion ? { action: deleteRunFor.bind(null, date), warnings: deletion.warnings } : undefined}
    />
  );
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
