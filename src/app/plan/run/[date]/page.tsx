import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { LoadingEditor } from "@/components/Loading";
import { NoPlan } from "@/components/NoPlan";
import { Page } from "@/components/Page";
import { RunEditor } from "@/components/RunEditor";
import { viewDraft } from "@/lib/drafts";
import { canMove, editDays } from "@/lib/moves";
import { isDay, localDate, runOn } from "@/lib/plan";
import { laterRuns } from "@/lib/planedit";
import { shapes } from "@/lib/rundays";
import { verifySession } from "@/lib/session";
import { usualPace } from "@/lib/shoes";
import { sameKey } from "@/lib/stepedit";
import { pacesFor, sizeBlocks } from "@/lib/steps";
import { addDays, mondayOf, weekBounds } from "@/lib/week";

import { addRunInDraft, checkRunInDraft, deleteRunFromDraft, saveRunInDraft } from "../../actions";

export const metadata: Metadata = { title: "Edit plan · Cadent" };

export default function DraftRunPage({ params, searchParams }: PageProps<"/plan/run/[date]">) {
  return (
    <Page>
      <Suspense fallback={<LoadingEditor />}>
        <Editor params={params} searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

// The run editor on the draft's run, or for a new one on a day without. Renders per request.
async function Editor({ params, searchParams }: Pick<PageProps<"/plan/run/[date]">, "params" | "searchParams">) {
  const { date } = await params;
  const { from } = await searchParams;
  if (!isDay(date)) notFound();
  await connection();
  const user = await verifySession();
  const today = localDate(new Date(), user.timeZone);
  const draft = viewDraft(user.id, today);
  if (!draft) return <NoPlan title="Edit run" />;
  const { plan, version, locked } = draft;
  const isLocked = (day: string) => day < today || locked.includes(day);
  const query = from === "settings" ? "?from=settings" : "";
  if (isLocked(date) || !weekBounds(plan, date)) redirect(`/plan${query}`);

  const paces = pacesFor(plan, usualPace(user.id, today));
  const save = saveRunInDraft.bind(null, version, date);
  const shared = { date, paces, prefs: user.prefs, query, back: `/plan/${mondayOf(date)}${query}`, draft: true, check: checkRunInDraft.bind(null, date), save };
  const run = runOn(plan, date);
  if (!run) return <RunEditor key={`new ${date}`} {...shared} from={{ shapes: shapes(plan, date, paces) }} add={addRunInDraft.bind(null, version, date)} />;

  const { type, distance_m, duration_s, zone, pace_s_per_km, extras } = run;
  const blocks = sizeBlocks(run, paces);
  const workout = { type, distance_m, duration_s, zone, pace_s_per_km, extras, ...(blocks.length > 0 && { blocks }) };
  const movable = canMove(plan, run, false);
  // This week's days gone by, and runs done early, can't swap.
  const week = Array.from({ length: 7 }, (_, n) => addDays(mondayOf(today), n));
  const gone = new Set([...locked, ...week.filter(isLocked)]);
  const days = editDays(plan, date, gone, today, user.prefs).map((d) => (isLocked(d.date) && !d.blocked ? { ...d, blocked: "That day is done." } : d));
  return (
    <RunEditor
      key={`${date} ${sameKey(workout)}`}
      {...shared}
      from={{ workout }}
      add={addRunInDraft.bind(null, version, date)}
      keepsType={type === "race"}
      later={laterRuns(plan, date, isLocked).map((r) => r.date)}
      move={movable ? { days, current: date, today } : undefined}
      remove={movable ? { action: deleteRunFromDraft.bind(null, version, date, query), warnings: [] } : undefined}
    />
  );
}
