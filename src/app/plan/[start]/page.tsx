import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { Arrow } from "@/components/Chevron";
import { DraftFoot } from "@/components/DraftFoot";
import { HeroFigure } from "@/components/Hero";
import { PLAIN_ICON_BUTTON } from "@/components/iconButton";
import { LoadingPlan } from "@/components/Loading";
import { NoPlan } from "@/components/NoPlan";
import { Page, Sheet, Top } from "@/components/Page";
import { SafetyNote } from "@/components/SafetyNote";
import { WeekDays } from "@/components/WeekDays";
import { WeekTools } from "@/components/WeekTools";
import { activitiesBetween } from "@/lib/activities";
import { viewDraft } from "@/lib/drafts";
import { dist, runTime, shortDate, shortDayLabel } from "@/lib/format";
import { LIFT_NAMES, liftKind } from "@/lib/lifts";
import { canMove } from "@/lib/moves";
import { localDate } from "@/lib/plan";
import { canRemoveWeek, weeksToCopy } from "@/lib/planedit";
import { verifySession } from "@/lib/session";
import { addDays, neighbourWeeks, weekOf } from "@/lib/week";

import { deleteInDraft, editPlanWith, moveInDraft, setLiftInDraft } from "../actions";

export const metadata: Metadata = { title: "Edit plan · Cadent" };

export default function PlanWeekPage({ params, searchParams }: PageProps<"/plan/[start]">) {
  return (
    <Page>
      <Suspense fallback={<LoadingPlan />}>
        <DraftWeek params={params} searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

// One week of the draft, with the Week page's own day list. Renders per request.
async function DraftWeek({ params, searchParams }: Pick<PageProps<"/plan/[start]">, "params" | "searchParams">) {
  const { start } = await params;
  const { from } = await searchParams;
  await connection();
  const user = await verifySession();
  const today = localDate(new Date(), user.timeZone);
  const draft = viewDraft(user.id, today);
  if (!draft) return <NoPlan title="Edit week" />;
  const { plan, version } = draft;
  const query = from === "settings" ? "?from=settings" : "";
  // A week gone by, or one just taken out of the draft, isn't here to edit.
  if (!plan.weeks.some((w) => w.start === start) || addDays(start, 6) < today) redirect(`/plan${query}`);
  const week = weekOf(plan, activitiesBetween(user.id, start, addDays(start, 6)), today, start)!;
  const { prev, next } = neighbourWeeks(plan, start);
  const isLocked = (date: string) => date < today || draft.locked.includes(date);
  const notes = [...draft.errors, ...draft.warnings].filter((f) => start <= f.day && f.day <= week.end);
  const { units } = user.prefs;

  return (
    <>
      <Top
        narrow
        back={{ href: `/plan${query}`, label: "Back to all weeks" }}
        title="Edit week"
        aside={
          <span className="-mr-3 flex text-ink">
            <WeekLink start={prev && addDays(prev, 6) >= today ? prev : undefined} query={query} label="Previous week" />
            <WeekLink start={next} query={query} label="Next week" next />
          </span>
        }
      >
        <HeroFigure
          title={`${shortDate(start)} to ${shortDate(week.end)}`}
          value={dist(week.planned_m, units)}
          unit={units}
          line={`${runTime(week.planned_s)} of running`}
          details={[`${week.runs_planned} ${week.runs_planned === 1 ? "run" : "runs"}, ${week.lifts_planned} ${week.lifts_planned === 1 ? "lift" : "lifts"}`, week.cutback && "Lighter week"]}
        />
      </Top>
      <Sheet narrow>
        {notes.length > 0 && (
          <div className="space-y-2">
            {notes.map((f) => (
              <SafetyNote key={f.day + f.message}>
                {shortDayLabel(f.day)}: {f.message}
              </SafetyNote>
            ))}
          </div>
        )}
        <WeekDays
          key={start}
          draft={{ query }}
          days={week.days.map((d) => ({
            day: d,
            canMove: d.runs.length > 0 && !isLocked(d.date) && canMove(plan, d.runs[0], false),
            canAdd: d.runs.length === 0 && !isLocked(d.date),
            canDelete: d.runs.length > 0 && !isLocked(d.date) && canMove(plan, d.runs[0], false),
            locked: isLocked(d.date),
            lift: d.lifts[0] && (liftKind(d.lifts[0].name) ?? d.lifts[0].name),
          }))}
          today={today}
          prefs={user.prefs}
          names={LIFT_NAMES}
          moveAction={moveInDraft.bind(null, version)}
          liftAction={setLiftInDraft.bind(null, version)}
          deleteAction={deleteInDraft.bind(null, version)}
        />
        <WeekTools
          key={`tools ${start}`}
          start={start}
          lighter={week.cutback}
          copies={weeksToCopy(plan, start)}
          removable={canRemoveWeek(plan, start, today)}
          edit={editPlanWith.bind(null, version)}
        />
      </Sheet>
      <DraftFoot userId={user.id} draft={draft} prefs={user.prefs} />
    </>
  );
}

/** Previous or next week, or an empty space of the same size where there's none to edit. */
function WeekLink({ start, query, label, next }: { start?: string; query: string; label: string; next?: boolean }) {
  if (!start) return <span className="size-11" />;
  return (
    <Link href={`/plan/${start}${query}`} replace aria-label={label} className={PLAIN_ICON_BUTTON}>
      <Arrow next={next} />
    </Link>
  );
}
