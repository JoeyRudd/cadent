"use client";

import { useActionState } from "react";

import { dayOfMonth, runTypeLabel, shortDate, shortDayLabel, weekday } from "@/lib/format";
import type { MoveDay } from "@/lib/moves";

// Run detail: move this run to any day of its week or the weeks either side, one tap per day. A day that
// already has a run shows a dot, and the two runs swap. `plannedOn` is the plan's day once the run has
// moved, for "Move back".
export function MoveRun({
  action,
  weeks,
  current,
  today,
  plannedOn,
  warnings,
}: {
  action: (prev: string | undefined, form: FormData) => Promise<string | undefined>;
  weeks: { start: string; days: MoveDay[] }[];
  current: string;
  today: string;
  plannedOn?: string;
  warnings: string[];
}) {
  const [error, formAction, pending] = useActionState(action, undefined);
  const days = weeks.flatMap((w) => w.days);

  return (
    <form id="move" action={formAction} className="flex scroll-mt-4 flex-col gap-4 rounded-card border border-line bg-surface p-4">
      <div>
        <h2 className="font-semibold">Move this run</h2>
        <p className="text-sm text-muted">
          {plannedOn && `Moved from ${shortDayLabel(plannedOn)}. `}Tap a day. A dot means it has a run, and the two swap.
        </p>
      </div>

      {weeks.map((week) => (
        <fieldset key={week.start} className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            {shortDate(week.start)} to {shortDate(week.days[6].date)}
          </legend>
          <div className="grid grid-cols-7 gap-1.5">
            {week.days.map((day) => {
              const isCurrent = day.date === current;
              const label = isCurrent
                ? `${shortDayLabel(day.date)}, where it is now`
                : day.blocked
                  ? `${shortDayLabel(day.date)}: ${day.blocked}`
                  : `Move to ${shortDayLabel(day.date)}${day.run ? `, swapping with the ${runTypeLabel(day.run).toLowerCase()}` : ""}`;
              return (
                <button
                  key={day.date}
                  type="submit"
                  name="to"
                  value={day.date}
                  disabled={pending || isCurrent || !!day.blocked}
                  aria-label={label}
                  aria-current={isCurrent ? "date" : undefined}
                  className={`flex h-15 flex-col items-center justify-center gap-0.5 rounded-button text-ink active:opacity-70 disabled:opacity-40 ${
                    isCurrent
                      ? "bg-accent text-on-accent disabled:opacity-100"
                      : `bg-bg ${day.date === today ? "border-2 border-accent" : "border border-line"}`
                  }`}
                >
                  <span className="text-xs">{weekday(day.date).charAt(0)}</span>
                  <span className="font-semibold leading-none">{dayOfMonth(day.date)}</span>
                  <span
                    aria-hidden="true"
                    className={`size-1.5 rounded-full ${isCurrent ? "bg-on-accent" : day.run ? "bg-accent" : ""}`}
                  />
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}

      {plannedOn && plannedOn !== current && (
        <button
          type="submit"
          name="to"
          value={plannedOn}
          disabled={pending || !!days.find((d) => d.date === plannedOn)?.blocked}
          className="h-11 rounded-button border border-line text-sm font-semibold text-ink active:opacity-70 disabled:opacity-50"
        >
          Move back to {shortDayLabel(plannedOn)}
        </button>
      )}

      {warnings.map((warning) => (
        <p key={warning} className="text-sm text-warning">
          {warning}
        </p>
      ))}
      {error && (
        <p role="alert" className="text-sm text-off-plan">
          {error}
        </p>
      )}
    </form>
  );
}
