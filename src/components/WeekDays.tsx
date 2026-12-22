"use client";

import { useOptimistic, useState, useTransition, type ReactNode } from "react";

import type { LiftResult } from "@/app/week/actions";
import { Segmented } from "@/components/ChoicePicker";
import { TEXT_BUTTON } from "@/components/iconButton";
import { MovableDays } from "@/components/MovableDays";
import { SavedNotes } from "@/components/SafetyNote";
import type { MoveResult } from "@/lib/moves";
import { shortDate } from "@/lib/format";

type LiftAction = (prev: LiftResult | undefined, form: FormData) => Promise<LiftResult>;

/** One day: whether it's today, its row as the page drew it, its run's drag grip if it has a run that can move, and its lift's kind. */
export type ShownDay = { date: string; today: boolean; row: ReactNode; grip?: ReactNode; lift?: string };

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
    <section>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Days</h2>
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
      <p className="text-sm text-muted">
        {editing ? "Pick a lift for each day. Each change saves straight away." : "Drag a run by its dots to move it. Two runs swap."}
      </p>
      <MovableDays action={moveAction} disabled={editing}>
        {days.map((d) => (
          <li
            key={d.date}
            data-date={d.date}
            className={`relative rounded-card data-dragging:z-10 data-dragging:bg-surface data-dragging:shadow-lg data-dragging:ring-2 data-dragging:ring-accent data-drop:ring-2 data-drop:ring-accent ${d.today ? "bg-accent-soft" : ""}`}
          >
            <div className="flex">
              <div className="min-w-0 flex-1">{d.row}</div>
              {/* A day without a grip keeps its room, so every row's right side lines up. */}
              {editing ? <span className="w-3" /> : (d.grip ?? <span className="w-11" />)}
            </div>
            {editing && <LiftPicker date={d.date} lift={d.lift} names={names} action={liftAction} onResult={setResult} />}
          </li>
        ))}
      </MovableDays>
      <SavedNotes result={result} />
    </section>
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
      className={`mx-3 mb-3 transition-opacity ${pending ? "opacity-60" : ""}`}
    />
  );
}
