"use client";

import { useOptimistic, useState, useTransition, type ReactNode } from "react";

import type { LiftResult } from "@/app/week/actions";
import { Segmented } from "@/components/ChoicePicker";
import { TEXT_BUTTON } from "@/components/iconButton";
import { MovableDays } from "@/components/MovableDays";
import type { MoveResult } from "@/lib/moves";
import { shortDate } from "@/lib/format";

type LiftAction = (prev: LiftResult | undefined, form: FormData) => Promise<LiftResult>;

/** One day: its row as the page drew it, its run's drag grip if it has a run that can move, and its lift's kind. */
export type ShownDay = { date: string; row: ReactNode; grip?: ReactNode; lift?: string };

/**
 * The Week page's days under a "Days" heading. Runs move by drag; "Edit lifts" swaps the grips for a
 * lift picker under each day, saved as soon as it's picked. `days` is Monday to Sunday.
 */
export function WeekDays({
  days,
  names,
  moveAction,
  liftAction,
}: {
  days: ShownDay[];
  names: readonly string[];
  moveAction: (from: string, to: string) => Promise<MoveResult>;
  liftAction: LiftAction;
}) {
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState<LiftResult>();

  return (
    <>
      <div className="mt-4 flex items-center justify-between">
        <h2 className="font-semibold">Days</h2>
        <button
          type="button"
          onClick={() => {
            setEditing(!editing);
            setResult(undefined);
          }}
          className={`-mr-3 ${TEXT_BUTTON}`}
        >
          {editing ? "Done" : "Edit lifts"}
        </button>
      </div>
      {editing && <p className="text-sm text-muted">Pick a lift for each day. Each change saves straight away.</p>}
      <MovableDays action={moveAction} disabled={editing}>
        {days.map((d) => (
          <li
            key={d.date}
            data-date={d.date}
            className="relative bg-surface first:rounded-t-card last:rounded-b-card data-dragging:z-10 data-dragging:shadow-lg data-dragging:ring-2 data-dragging:ring-accent data-drop:bg-accent-soft"
          >
            <div className="flex">
              <div className="min-w-0 flex-1">{d.row}</div>
              {!editing && d.grip}
            </div>
            {editing && <LiftPicker date={d.date} lift={d.lift} names={names} action={liftAction} onResult={setResult} />}
          </li>
        ))}
      </MovableDays>
      {result && "error" in result && (
        <p role="alert" className="mt-2 text-sm text-off-plan">
          {result.error}
        </p>
      )}
      {result && "warnings" in result && result.warnings.length > 0 && (
        <div role="status" className="mt-2 space-y-1">
          {result.warnings.map((warning) => (
            <p key={warning} className="text-sm text-warning">
              {warning}
            </p>
          ))}
        </div>
      )}
    </>
  );
}

/** None or one of `names` for a day. Picking saves at once; only this day waits on it. */
function LiftPicker({
  date,
  lift,
  names,
  action,
  onResult,
}: {
  date: string;
  lift?: string;
  names: readonly string[];
  action: LiftAction;
  onResult: (result: LiftResult) => void;
}) {
  const [shown, show] = useOptimistic(lift ?? "");
  const [pending, start] = useTransition();

  function pick(name: string) {
    const form = new FormData();
    form.set("date", date);
    form.set("name", name);
    start(async () => {
      show(name);
      onResult(await action(undefined, form));
    });
  }

  return (
    <Segmented
      legend={`Lift on ${shortDate(date)}`}
      name={`lift-${date}`}
      options={["", ...names].map((name) => ({ value: name, label: name || "None" }))}
      value={shown}
      onPick={pick}
      disabled={pending}
      className={`mx-4 mb-3 bg-bg transition-opacity ${pending ? "opacity-60" : ""}`}
    />
  );
}
