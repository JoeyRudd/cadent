import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { AddWeek } from "@/components/AddWeek";
import { DraftFoot } from "@/components/DraftFoot";
import { HeroWords } from "@/components/Hero";
import { ROW_LINK } from "@/components/iconButton";
import { LoadingPlan } from "@/components/Loading";
import { NoPlan } from "@/components/NoPlan";
import { Page, Sheet, Top } from "@/components/Page";
import { PlanDetails } from "@/components/PlanDetails";
import { viewDraft } from "@/lib/drafts";
import { distance, shortDate } from "@/lib/format";
import { DEEPER } from "@/lib/navigation";
import { localDate, type Run } from "@/lib/plan";
import { verifySession } from "@/lib/session";
import { addDays } from "@/lib/week";

import { editPlanWith } from "./actions";

export const metadata: Metadata = { title: "Edit plan · Cadent" };

export default function PlanPage({ searchParams }: PageProps<"/plan">) {
  return (
    <Page>
      <Suspense fallback={<LoadingPlan />}>
        <Weeks searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

// The plan editor's first page: every week still to come, from the draft if there is one. Renders per request.
// `?from=settings` when opened from Settings, so Back returns there; otherwise Back goes to Week.
async function Weeks({ searchParams }: Pick<PageProps<"/plan">, "searchParams">) {
  const { from } = await searchParams;
  await connection();
  const user = await verifySession();
  const today = localDate(new Date(), user.timeZone);
  const draft = viewDraft(user.id, today);
  if (!draft) return <NoPlan title="Edit plan" />;
  const { plan, diff, errors, warnings } = draft;
  const { units } = user.prefs;
  const settings = from === "settings";
  const edit = editPlanWith.bind(null, draft.version);

  const weeks = plan.weeks
    .filter((w) => addDays(w.start, 6) >= today)
    .map((w) => {
      const end = addDays(w.start, 6);
      const within = ({ day }: { day: string }) => w.start <= day && day <= end;
      const runs = w.sessions.filter((s): s is Run => s.kind === "run");
      return {
        ...w,
        runs,
        metres: runs.reduce((sum, r) => sum + r.distance_m, 0),
        broken: errors.some(within),
        noted: warnings.some(within),
        // All of a first plan is new.
        changed: draft.live !== undefined && (diff.weeks.some((d) => d.start === w.start) || diff.days.some((d) => within({ day: d.date }))),
      };
    });
  const most = Math.max(1, ...weeks.map((w) => w.metres));

  return (
    <>
      <Top narrow back={settings ? { href: "/settings", label: "Back to Settings" } : { href: "/week", label: "Back to Week" }} title="Edit plan">
        <HeroWords
          over={plan.name}
          title={`${weeks.length} ${weeks.length === 1 ? "week" : "weeks"} to go`}
          details={["Tap a week to change it. The brighter part of each bar is the long run or race."]}
        />
      </Top>
      <Sheet narrow>
        <section>
          <h2 className="text-lg font-semibold">Weeks</h2>
          <ul className="-mx-3 mt-1">
            {weeks.map((w) => (
              <li key={w.start}>
                <Link href={`/plan/${w.start}${settings ? "?from=settings" : ""}`} transitionTypes={DEEPER} className={`flex min-h-14 items-center gap-3 rounded-card px-3 py-2 ${ROW_LINK}`}>
                  <span className="w-14 shrink-0">
                    <span className="block text-sm font-semibold">{shortDate(w.start)}</span>
                    {w.cutback && <span className="block text-sm text-muted">Lighter</span>}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span aria-hidden="true" className="flex h-2 gap-0.5" style={{ width: `${(w.metres / most) * 100}%` }}>
                      {w.runs.map((r) => (
                        <span key={r.date} className={`rounded-full ${r.type === "long" || r.type === "race" ? "bg-accent" : "bg-quiet/40"}`} style={{ flexGrow: r.distance_m }} />
                      ))}
                    </span>
                    {(w.broken || w.noted || w.changed) && (
                      <span className="mt-1 flex gap-2 text-sm">
                        {w.broken ? <span className="text-warning">Over the safe limit</span> : w.noted && <span className="text-off-plan">Safety note</span>}
                        {w.changed && <span className="text-accent">Changed</span>}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-right">{w.metres > 0 ? distance(w.metres, units) : "No runs"}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="-mx-3">
            <AddWeek action={edit.bind(null, { kind: "addWeek" })} />
          </div>
        </section>
        <section>
          <h2 className="text-lg font-semibold">The plan</h2>
          <div className="-mx-3 mt-1">
            <PlanDetails name={plan.name} race={plan.race} zones={plan.zones} units={units} today={today} edit={edit} />
          </div>
        </section>
      </Sheet>
      <DraftFoot userId={user.id} draft={draft} prefs={user.prefs} />
    </>
  );
}
