import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { Chevron } from "@/components/Chevron";
import { HeroWords } from "@/components/Hero";
import { FOCUS_RING } from "@/components/iconButton";
import { LoadingCheck } from "@/components/Loading";
import { NoPlan } from "@/components/NoPlan";
import { Page, Sheet, Top } from "@/components/Page";
import { changedPlan } from "@/lib/changes";
import { checkPlan } from "@/lib/check";
import { ago, dayLabel, shortDate } from "@/lib/format";
import { localDate } from "@/lib/plan";
import { type Finding, WHY } from "@/lib/rules";
import { verifySession } from "@/lib/session";
import { addDays } from "@/lib/week";

export const metadata: Metadata = { title: "Plan check · Cadent" };

type WeekFindings = { index: number; start: string; findings: Finding[] };

export default function Check({ searchParams }: PageProps<"/check">) {
  return (
    <Page>
      <Suspense fallback={<LoadingCheck />}>
        <Findings searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

// Reads Garmin history from the database, so it renders per request instead of at build time.
// `?from=settings` when opened from Settings, so Back returns there; otherwise Back goes to Week.
async function Findings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { from } = await searchParams;
  await connection();
  const user = await verifySession();
  const today = localDate(new Date(), user.timeZone);
  const current = changedPlan(user.id, today);
  if (!current) return <NoPlan title="Plan check" />;
  const { plan, history } = current;
  const findings = checkPlan(plan, history, today, current.from);
  const weeks = plan.weeks
    .map((week) => {
      const days = new Set(week.sessions.map((s) => s.date));
      return { index: week.index, start: week.start, findings: findings.filter((f) => days.has(f.day)) };
    })
    .filter((week) => week.findings.length > 0);

  const warnings = findings.filter((f) => f.severity === "warning").length;
  const errors = findings.length - warnings;
  const parts = [count(warnings, "warning"), count(errors, "error")].filter(Boolean);

  return (
    <>
      <Top
        narrow
        back={from === "settings" ? { href: "/settings", label: "Back to Settings" } : { href: "/week", label: "Back to Week" }}
        title={plan.name}
      >
        <HeroWords
          over="Plan check"
          title={findings.length === 0 ? "Plan looks safe" : parts.join(", ")}
          details={[
            findings.length === 0
              ? "The plan passes every safety rule."
              : "Checked against the safety rules. Errors need a change to the plan.",
          ]}
        />
      </Top>
      <Sheet narrow>
        {weeks.map((week) => (
          <Week key={week.index} week={week} />
        ))}
        {/* When Garmin last synced: long runs to come count what was run up to then, so a stale sync shows here. */}
        <p className="text-sm text-muted">
          {current.synced
            ? `Counts your runs up to the last Garmin sync, ${ago(current.synced, new Date())}, then the plan.`
            : "Not synced with Garmin yet, so only the plan counts."}
        </p>
      </Sheet>
    </>
  );
}

function Week({ week }: { week: WeekFindings }) {
  return (
    <section>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">Week {week.index}</h2>
        <p className="text-sm text-muted">{weekRange(week.start)}</p>
      </div>
      <ul className="mt-3 space-y-3">
        {week.findings.map((finding) => (
          <FindingRow key={`${finding.day} ${finding.code}`} finding={finding} />
        ))}
      </ul>
    </section>
  );
}

function FindingRow({ finding }: { finding: Finding }) {
  const error = finding.severity === "error";
  const why = WHY[finding.code];
  return (
    <li className="flex gap-3">
      <span
        className={`mt-1.5 size-2.5 shrink-0 rounded-full ${error ? "bg-warning" : "bg-off-plan"}`}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {dayLabel(finding.day)}{" "}
          <span
            className={`ml-1 ${error ? "text-warning" : "text-off-plan"}`}
          >
            {error ? "Error" : "Warning"}
          </span>
        </p>
        <p className={`mt-1 text-sm ${error ? "text-warning" : "text-muted"}`}>{finding.message}</p>
        <details className="group mt-1">
          <summary
            className={`flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-button text-sm font-medium text-accent ${FOCUS_RING}`}
          >
            Why this rule
            <span className="rotate-90 transition-transform group-open:-rotate-90">
              <Chevron />
            </span>
          </summary>
          <p className="text-sm text-muted">{why.reason}</p>
          {why.source && (
            <a
              href={why.source.href}
              className={`mt-1 flex min-h-11 items-center rounded-button text-xs text-muted ${FOCUS_RING}`}
              target="_blank"
              rel="noreferrer"
            >
              <span>
                Source: <span className="underline">{why.source.label}</span>
              </span>
            </a>
          )}
        </details>
      </div>
    </li>
  );
}

/** 2, "warning" → "2 warnings"; 0 → "". */
function count(n: number, noun: string): string {
  if (n === 0) return "";
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/** "2026-10-19" → "Oct 19 to Oct 25". */
function weekRange(start: string): string {
  return `${shortDate(start)} to ${shortDate(addDays(start, 6))}`;
}
