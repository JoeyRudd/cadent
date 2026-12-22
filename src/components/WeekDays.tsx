"use client";

import { useOptimistic, useState, useTransition, type ReactNode } from "react";

import type { DayResult } from "@/app/week/actions";
import { AddRun, type AddChoice } from "@/components/AddRun";
import { Segmented } from "@/components/ChoicePicker";
import { TEXT_BUTTON } from "@/components/iconButton";
import { MovableDays } from "@/components/MovableDays";
import { SavedNotes } from "@/components/SafetyNote";
import type { MoveResult } from "@/lib/moves";
import { shortDate } from "@/lib/format";

type LiftAction = (prev: DayResult | undefined, form: FormData) => Promise<DayResult>;
type RunAction = (date: string) => Promise<DayResult>;

/** One day: whether it's today, its row as the page drew it, its run's drag grip if it has a run that can move, its lift's kind, and what can be done about its run. */
export type ShownDay = { date: string; today: boolean; row: ReactNode; grip?: ReactNode; lift?: string; canAdd: boolean; choices: AddChoice[]; canDelete: boolean; deleted?: string };

/**
 * The Week page's days under a "Days" heading. Runs move by drag; "Edit days" swaps the grips for
 * each day's run buttons and lift picker, saved as soon as they're used. `days` is Monday to Sunday.
 */
export function WeekDays({
  days,
  names,
  moveAction,
  liftAction,
  addAction,
  deleteAction,
  restoreAction,
}: {
  days: ShownDay[];
  names: readonly string[];
  moveAction: (from: string, to: string) => Promise<MoveResult>;
  liftAction: LiftAction;
  addAction: (date: string, type: string, distance_m: number) => Promise<DayResult>;
  deleteAction: RunAction;
  restoreAction: RunAction;
}) {
  const [editing, setEditing] = useState(false);
  // What the last edit came back with, shown under its day.
  const [saved, setSaved] = useState<{ date: string; result: DayResult }>();
  const savedOn = (date: string) => (result: DayResult) => setSaved({ date, result });

  return (
    <section>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Days</h2>
        <button
          type="button"
          onClick={() => {
            setEditing(!editing);
            setSaved(undefined);
          }}
          className={`-mr-3 ${TEXT_BUTTON}`}
        >
          {editing ? "Done" : "Edit days"}
        </button>
      </div>
      <p className="text-sm text-muted">
        {editing ? "Add or delete runs, and pick a lift for each day. Each change saves straight away." : "Drag a run by its dots to move it. Two runs swap."}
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
            {editing && (
              <>
                {/* Lined up with the row's words, past the day's name. */}
                <div className="-mt-2 ml-14 flex flex-wrap empty:hidden">
                  {d.canDelete && <RunButton label="Delete run" date={d.date} action={deleteAction} onResult={savedOn(d.date)} />}
                  {d.canAdd && <AddRun date={d.date} choices={d.choices} action={addAction} onResult={savedOn(d.date)} />}
                  {d.deleted && <RunButton label={`Put back ${d.deleted}`} date={d.date} action={restoreAction} onResult={savedOn(d.date)} />}
                </div>
                <LiftPicker date={d.date} lift={d.lift} names={names} action={liftAction} onResult={savedOn(d.date)} />
                {saved?.date === d.date && (
                  <div className="mx-3 mb-3 empty:hidden">
                    <SavedNotes result={saved.result} />
                  </div>
                )}
              </>
            )}
          </li>
        ))}
      </MovableDays>
    </section>
  );
}

/** A word that acts on the day's run at once. */
function RunButton({ label, date, action, onResult }: { label: string; date: string; action: RunAction; onResult: (result: DayResult) => void }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      aria-label={`${label} on ${shortDate(date)}`}
      disabled={pending}
      onClick={() => start(async () => onResult(await action(date)))}
      className={`cursor-pointer disabled:opacity-60 ${TEXT_BUTTON}`}
    >
      {label}
    </button>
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
  onResult: (result: DayResult) => void;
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
