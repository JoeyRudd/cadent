"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";

import type { SaveResult } from "@/app/run/[date]/actions";
import { DIALOG, FOCUS_RING, PRIMARY_BUTTON, RAISED_BUTTON } from "@/components/iconButton";
import { SafetyNote, SavedNotes } from "@/components/SafetyNote";
import { dayOfMonth, dist, METRES, runTime, shortDayLabel, weekday, type Units } from "@/lib/format";
import type { MoveDay } from "@/lib/moves";

/** What the length stepper starts from: the run as planned now, and the plan's own distance if it was changed. */
type Length = {
  distance_m: number;
  duration_s?: number;
  planned_distance_m?: number;
  /** Shown and stepped in minutes rather than distance (the user's prefs, for a run with a time). */
  byTime: boolean;
  units: Units;
};

/** A day the run could go to: what's on it now in short ("70", "Race"), and what the safety rules would say about moving there. */
export type EditDay = MoveDay & { figure?: string; warnings: string[] };

type Props = {
  action: (prev: SaveResult | undefined, form: FormData) => Promise<SaveResult>;
  /** Undefined for a run that can only move (skipped, or already run). */
  length?: Length;
  /** Where it can go. Undefined for a run that stays on its day. */
  move?: {
    /** Whole weeks, Monday to Sunday. */
    days: EditDay[];
    current: string;
    today: string;
    /** The plan's day, once the run has moved. */
    plannedOn?: string;
  };
};

// Run detail: "Edit run" opens a sheet to change the run's length and its day, saved together. Opens on its
// own when the page is reached at #edit (Today's Edit, the Week page's drag handle).
export function EditRun(props: Props) {
  const sheet = useRef<HTMLDialogElement>(null);
  // Counts the times it's been closed, so the form starts afresh each time it's opened.
  const [closed, setClosed] = useState(0);
  // The run's new day, once it's saved there with something to read first: closing the sheet goes to it.
  const movedTo = useRef<string>(undefined);
  const router = useRouter();

  useEffect(() => {
    if (window.location.hash === "#edit") sheet.current?.showModal();
  }, []);

  return (
    <>
      <button type="button" onClick={() => sheet.current?.showModal()} className={`w-full cursor-pointer ${RAISED_BUTTON}`}>
        Edit run
      </button>
      <dialog
        ref={sheet}
        aria-labelledby="edit-run"
        // A tap on the backdrop is a tap on the dialog itself, outside its content: that closes it.
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        onClose={() => {
          setClosed((n) => n + 1);
          if (movedTo.current) router.push(`/run/${movedTo.current}`);
          movedTo.current = undefined;
        }}
        className={DIALOG}
      >
        <EditForm key={closed} {...props} close={() => sheet.current?.close()} onMoved={(to) => (movedTo.current = to)} />
      </dialog>
    </>
  );
}

function EditForm({ action, length, move, close, onMoved }: Props & { close: () => void; onMoved: (to: string) => void }) {
  // Close once it's saved with nothing to say about it; with a warning, stay open to show it.
  const [result, formAction, pending] = useActionState(async (prev: SaveResult | undefined, form: FormData) => {
    const saved = await action(prev, form);
    if ("warnings" in saved && saved.movedTo) onMoved(saved.movedTo);
    if ("warnings" in saved && saved.warnings.length === 0) close();
    return saved;
  }, undefined);
  // How far the stepper has gone, from the run's length now or (after Reset) from the plan's own. It holds only
  // for the length it was made against: once a save changes that, it's back to no steps.
  const [stepper, setStepper] = useState({ base: length?.distance_m, steps: 0, fromPlan: false });
  const { steps, fromPlan } = stepper.base === length?.distance_m ? stepper : { steps: 0, fromPlan: false };
  const [to, setTo] = useState(move?.current);

  const stepped = length && lengthAt(length, steps, fromPlan);
  const ownLength = length && (length.planned_distance_m ?? length.distance_m);
  const lengthChanged = !!length && stepped!.metres !== length.distance_m;
  const moved = !!move && to !== move.current;
  const lengthOff = !!length && stepped!.metres !== ownLength;
  // The day Reset goes back to: the plan's, unless the run can't return there.
  const ownDay = move?.plannedOn && !move.days.find((d) => d.date === move.plannedOn)?.blocked ? move.plannedOn : move?.current;
  const dayOff = !!move && to !== ownDay;

  const target = move?.days.find((d) => d.date === to);
  const saved = result && "warnings" in result ? result : undefined;

  function step(by: number) {
    setStepper({ base: length?.distance_m, steps: steps + by, fromPlan });
  }

  function reset() {
    setStepper({ base: length?.distance_m, steps: 0, fromPlan: true });
    setTo(ownDay);
  }

  return (
    <form action={formAction} className="flex flex-col gap-5 px-6 pt-4 pb-8">
      <div className="flex items-center justify-between">
        <h2 id="edit-run" className="text-lg font-semibold">
          Edit run
        </h2>
        <button type="button" onClick={close} className={`-mr-3 h-11 cursor-pointer rounded-full px-3 text-sm font-medium text-muted ${FOCUS_RING}`}>
          {saved ? "Close" : "Cancel"}
        </button>
      </div>

      {length && stepped && (
        <section className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-lg font-semibold">Length</h3>
            {lengthOff && <p className="text-sm text-muted">Plan was {lengthAt(length, 0, true).shown}</p>}
          </div>
          <div className="flex items-center gap-2 rounded-full bg-soft p-1">
            <StepButton label="Shorter" disabled={!stepped.canShorten} onClick={() => step(-1)}>
              <path d="M5 12h14" />
            </StepButton>
            <output aria-live="polite" className="flex flex-1 items-baseline justify-center gap-2">
              <span className="text-2xl font-semibold tracking-tight">{stepped.shown}</span>
              {stepped.backup && <span className="text-sm text-muted">{stepped.backup}</span>}
            </output>
            <StepButton label="Longer" onClick={() => step(1)}>
              <path d="M12 5v14M5 12h14" />
            </StepButton>
          </div>
          {lengthChanged && (lengthOff ? <input type="hidden" name="distance_m" value={stepped.metres} /> : <input type="hidden" name="reset" value="1" />)}
        </section>
      )}

      {move && (
        <section className="flex flex-col gap-3">
          <div>
            <h3 className="text-lg font-semibold">Day</h3>
            <p aria-live="polite" className="text-sm text-muted">
              {moved
                ? target?.run
                  ? `Swaps with the ${target.run.toLowerCase()} on ${shortDayLabel(to!)}`
                  : `Moves to ${shortDayLabel(to!)}`
                : `${move.plannedOn ? `Moved from ${shortDayLabel(move.plannedOn)}. ` : ""}Pick a day that has a run and the two swap.`}
            </p>
          </div>
          <Days {...move} to={to!} figure={stepped?.figure ?? move.days.find((d) => d.date === move.current)?.figure} onPick={setTo} />
          {moved && <input type="hidden" name="to" value={to} />}
        </section>
      )}

      {!saved && (
        <div role="status" className="space-y-2 empty:hidden">
          {target?.warnings.map((warning) => (
            <SafetyNote key={warning}>{warning}</SafetyNote>
          ))}
        </div>
      )}
      <SavedNotes result={result} />

      {saved?.movedTo ? (
        // Saved, with something to read first: the run is on its new day's page now.
        <Link href={`/run/${saved.movedTo}`} className={`flex items-center justify-center ${PRIMARY_BUTTON}`}>
          Saved, see the run
        </Link>
      ) : (
        <div className="flex gap-2.5">
          <button type="submit" disabled={pending || (!lengthChanged && !moved)} className={`flex-1 cursor-pointer ${PRIMARY_BUTTON}`}>
            {pending ? "Saving…" : "Save changes"}
          </button>
          {(lengthOff || dayOff) && (
            <button
              type="button"
              onClick={reset}
              disabled={pending}
              className={`h-13 cursor-pointer rounded-full bg-soft px-6 font-semibold active:opacity-80 disabled:opacity-50 ${FOCUS_RING}`}
            >
              Reset
            </button>
          )}
        </div>
      )}
    </form>
  );
}

/** The stepper `steps` from the run's length now, or with `fromPlan` from the plan's: in metres, and as shown. */
function lengthAt({ distance_m, duration_s, planned_distance_m, byTime, units }: Length, steps: number, fromPlan: boolean) {
  const from_m = fromPlan ? (planned_distance_m ?? distance_m) : distance_m;
  const perMetre = duration_s === undefined ? undefined : duration_s / distance_m;
  const timed = byTime && perMetre !== undefined;
  // Whole minutes, or the distance to one decimal: steps of 5 minutes from 10, or half a km (or mile) from 1.
  const start = timed ? Math.round((from_m * perMetre) / 60) : Number(dist(from_m, units));
  const { step, least } = timed ? { step: 5, least: 10 } : { step: 0.5, least: 1 };
  const value = start + steps * step;
  // Minutes are turned into the distance at the run's pace; the server keeps metres only. No steps is exactly where it began.
  const metres = steps === 0 ? from_m : timed ? Math.round((value * 60) / perMetre) : Math.round(value * METRES[units]);
  const km = `${dist(metres, units)} ${units}`;
  return {
    metres,
    shown: timed ? runTime(value * 60) : `${value.toFixed(1)} ${units}`,
    backup: timed ? `about ${km}` : perMetre !== undefined ? runTime(metres * perMetre) : undefined,
    figure: timed ? String(value) : value.toFixed(1),
    canShorten: value - step >= least,
  };
}

/** The weeks as a calendar: each day over what's on it, as it would be with the run on `to`. */
function Days({
  days,
  current,
  today,
  to,
  figure,
  onPick,
}: NonNullable<Props["move"]> & { to: string; figure?: string; onPick: (date: string) => void }) {
  const swapped = days.find((d) => d.date === to)?.figure;
  return (
    <div className="-mx-2 grid grid-cols-7 gap-x-0.5 gap-y-1">
      {days.slice(0, 7).map((d) => (
        <span key={d.date} aria-hidden="true" className="text-center text-xs text-muted">
          {weekday(d.date)}
        </span>
      ))}
      {days.map((day) => {
        const picked = day.date === to;
        const from = day.date === current;
        const label = from
          ? `${shortDayLabel(day.date)}, where it is now`
          : `${shortDayLabel(day.date)}${day.blocked ? `: ${day.blocked}` : day.run ? `, swapping with the ${day.run.toLowerCase()}` : ""}`;
        return (
          <button
            key={day.date}
            type="button"
            aria-label={label}
            aria-pressed={picked}
            disabled={!!day.blocked}
            onClick={() => onPick(day.date)}
            className={`flex h-13 cursor-pointer flex-col items-center justify-center rounded-card active:opacity-70 disabled:cursor-default ${FOCUS_RING} ${
              picked ? "bg-action text-on-action" : from ? "ring-2 ring-quiet ring-inset" : day.blocked || day.date < today ? "text-muted" : ""
            }`}
          >
            <span className={`leading-5 ${day.blocked ? "" : "font-semibold"}`}>{dayOfMonth(day.date)}</span>
            <span className={`h-4 text-xs ${picked ? "" : "text-muted"}`}>{picked ? figure : from ? swapped : day.figure}</span>
          </button>
        );
      })}
    </div>
  );
}

function StepButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`flex size-13 cursor-pointer items-center justify-center rounded-full bg-raised active:opacity-70 disabled:opacity-40 ${FOCUS_RING}`}
    >
      <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
        {children}
      </svg>
    </button>
  );
}
