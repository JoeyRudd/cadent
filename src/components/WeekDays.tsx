"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";

import type { DayResult } from "@/app/week/actions";
import { Segmented } from "@/components/ChoicePicker";
import { ROW_LINK, TEXT_BUTTON } from "@/components/iconButton";
import { MovableDays } from "@/components/MovableDays";
import { SavedNotes } from "@/components/SafetyNote";
import { GripDots } from "@/components/StepList";
import { WeekDayRow } from "@/components/WeekDayRow";
import { runLabel, shortDate, type Prefs } from "@/lib/format";
import type { MoveResult } from "@/lib/moves";
import { DEEPER } from "@/lib/navigation";
import type { Run } from "@/lib/plan";
import type { WeekDay } from "@/lib/week";

type LiftAction = (prev: DayResult | undefined, form: FormData) => Promise<DayResult>;
type RunAction = (date: string) => Promise<DayResult>;

/** One day, its lift's kind, and what can be done about its run; `locked` when nothing on it can change; `deleted` is the plan's own run, to put back. */
export type ShownDay = { day: WeekDay; lift?: string; canMove: boolean; canAdd: boolean; canDelete: boolean; locked?: boolean; deleted?: Run };

/** An edit as it's made: a run moved, a day's run deleted or put back, or its lift picked. */
type Edit = { from: string; to: string } | { date: string; run: "delete" | "restore" } | { date: string; lift: string };

/**
 * The Week page's days under a "Days" heading. Runs move by drag; "Edit days" swaps the grips for
 * each day's run buttons and lift picker, saved as soon as they're used. An edit shows at once, and goes back
 * if the server refuses it. `days` is Monday to Sunday. In the plan editor (`draft`, with the query its links
 * carry) a run opens its editor there.
 */
export function WeekDays({
  days,
  today,
  prefs,
  names,
  moveAction,
  liftAction,
  deleteAction,
  restoreAction,
  draft,
}: {
  days: ShownDay[];
  today: string;
  prefs: Prefs;
  names: readonly string[];
  moveAction: (from: string, to: string) => Promise<MoveResult>;
  liftAction: LiftAction;
  deleteAction: RunAction;
  /** Left out where a deleted run comes back with Undo instead. */
  restoreAction?: RunAction;
  draft?: { query: string };
}) {
  const [editing, setEditing] = useState(false);
  // What the last edit came back with, shown under its day.
  const [saved, setSaved] = useState<{ date: string; result: DayResult }>();
  const [shown, show] = useOptimistic(days, (now: ShownDay[], edit: Edit) => edited(now, edit, today));
  // A draft's edits each name the version they're made to, so the next one waits for the last.
  const busy = draft !== undefined && shown !== days;
  const editHref = (date: string) => (draft ? `/plan/run/${date}${draft.query}` : `/run/${date}/edit?from=week`);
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
        {editing ? `Add or delete runs, and pick a lift for each day. Each change saves ${draft ? "to your draft" : "straight away"}.` : "Drag a run by its dots to move it. Two runs swap."}
      </p>
      <MovableDays action={moveAction} onMove={(from, to) => show({ from, to })} disabled={editing || busy}>
        {shown.map(({ day, ...d }) => (
          <li
            key={day.date}
            data-date={day.date}
            className={`relative rounded-card data-dragging:z-10 data-dragging:bg-surface data-dragging:shadow-lg data-dragging:ring-2 data-dragging:ring-accent data-drop:ring-2 data-drop:ring-accent ${day.date === today ? "bg-accent-soft" : ""}`}
          >
            <div className="flex">
              <div className="min-w-0 flex-1">
                <WeekDayRow day={day} isToday={day.date === today} prefs={prefs} href={draft && (d.locked ? null : editHref(day.date))} />
              </div>
              {/* A day without a grip keeps its room, so every row's right side lines up. */}
              {editing ? <span className="w-3" /> : d.canMove ? <Grip date={day.date} href={`${editHref(day.date)}#move`} /> : <span className="w-11" />}
            </div>
            {editing && (
              <>
                {/* Lined up with the row's words, past the day's name. */}
                <div className="-mt-2 ml-14 flex flex-wrap empty:hidden">
                  {d.canDelete && <RunButton label="Delete run" date={day.date} disabled={busy} action={deleteAction} onPress={() => show({ date: day.date, run: "delete" })} onResult={savedOn(day.date)} />}
                  {d.canAdd && (
                    <Link href={editHref(day.date)} transitionTypes={DEEPER} aria-label={`Add a run on ${shortDate(day.date)}`} className={TEXT_BUTTON}>
                      Add run
                    </Link>
                  )}
                  {d.deleted && restoreAction && <RunButton label={`Put back ${runLabel(d.deleted).toLowerCase()}`} date={day.date} action={restoreAction} onPress={() => show({ date: day.date, run: "restore" })} onResult={savedOn(day.date)} />}
                </div>
                {!d.locked && <LiftPicker date={day.date} lift={d.lift} names={names} disabled={busy} action={liftAction} onPress={(lift) => show({ date: day.date, lift })} onResult={savedOn(day.date)} />}
                {saved?.date === day.date && (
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

/** `days` with `edit` made to them, as the server will send them back if it allows it. */
function edited(days: ShownDay[], edit: Edit, today: string): ShownDay[] {
  if ("from" in edit) {
    const [from, to] = [edit.from, edit.to].map((date) => days.find((d) => d.day.date === date)!);
    return days.map((d) => (d === from ? withRuns(from, to.day.runs, today, to) : d === to ? withRuns(to, from.day.runs, today, from) : d));
  }
  return days.map((d) => {
    if (d.day.date !== edit.date) return d;
    if ("lift" in edit) return { ...d, lift: edit.lift, day: { ...d.day, lifts: edit.lift ? [{ date: edit.date, kind: "lift", name: edit.lift }] : [] } };
    if (edit.run === "restore") return { ...withRuns(d, d.deleted ? [d.deleted] : [], today), deleted: undefined };
    const [run] = d.day.runs;
    // Only the plan's own run, on its own day, can be put back.
    return { ...withRuns(d, [], today), deleted: run.added || run.planned_date ? undefined : run };
  });
}

/** `d` with `runs` in place of its own; `other` is the day they come from, for whether they can move on. */
function withRuns(d: ShownDay, runs: Run[], today: string, other?: ShownDay): ShownDay {
  const { date, recorded } = d.day;
  const has = runs.length > 0;
  const status = recorded > 0 ? (has ? d.day.status : "extra") : !has ? "rest" : date < today ? "missed" : "upcoming";
  return {
    ...d,
    canMove: has && (other?.canMove ?? true),
    canAdd: !has && date >= today && recorded === 0,
    canDelete: has && (other?.canDelete ?? true),
    deleted: has ? undefined : d.deleted,
    day: { ...d.day, runs, planned_m: runs.reduce((sum, run) => sum + run.distance_m, 0), status },
  };
}

/** A run's drag handle. Tapped, or with the keyboard, it opens the run's day picker instead. */
function Grip({ date, href }: { date: string; href: string }) {
  return (
    <Link
      href={href}
      transitionTypes={DEEPER}
      data-drag={date}
      aria-label={`Move the run on ${shortDate(date)}`}
      className={`flex w-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-card text-quiet active:cursor-grabbing ${ROW_LINK}`}
    >
      <GripDots />
    </Link>
  );
}

/** A word that acts on the day's run at once. */
function RunButton({ label, date, disabled, action, onPress, onResult }: { label: string; date: string; disabled?: boolean; action: RunAction; onPress: () => void; onResult: (result: DayResult) => void }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      aria-label={`${label} on ${shortDate(date)}`}
      disabled={pending || disabled}
      onClick={() =>
        start(async () => {
          onPress();
          onResult(await action(date));
        })
      }
      className={`cursor-pointer disabled:opacity-60 ${TEXT_BUTTON}`}
    >
      {label}
    </button>
  );
}

/** None or one of `names` for a day. Picking saves at once; only this day waits on it, unless `disabled`. */
function LiftPicker({
  date,
  lift,
  names,
  disabled,
  action,
  onPress,
  onResult,
}: {
  date: string;
  lift?: string;
  names: readonly string[];
  disabled: boolean;
  action: LiftAction;
  onPress: (name: string) => void;
  onResult: (result: DayResult) => void;
}) {
  const [pending, start] = useTransition();

  function pick(name: string) {
    const form = new FormData();
    form.set("date", date);
    form.set("name", name);
    start(async () => {
      onPress(name);
      onResult(await action(undefined, form));
    });
  }

  return (
    <Segmented
      legend={`Lift on ${shortDate(date)}`}
      name={`lift-${date}`}
      options={["", ...names].map((name) => ({ value: name, label: name || "None" }))}
      value={lift ?? ""}
      onPick={pick}
      disabled={pending || disabled}
      className="mx-3 mb-3"
    />
  );
}
