"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";

import { FOCUS_RING, PRIMARY_BUTTON, TEXT_BUTTON } from "@/components/iconButton";
import type { ChangeResult } from "@/lib/changes";
import { dist, METRES, runTime, type Units } from "@/lib/format";

/** What the length stepper starts from: the run as planned now, and the plan's own distance if it was changed. */
type Length = {
  distance_m: number;
  duration_s?: number;
  planned_distance_m?: number;
  /** Shown and stepped in minutes rather than distance (the user's prefs, for a run with a time). */
  byTime: boolean;
  units: Units;
};

// Run detail: "Edit" in the header opens a sheet to change the run's length and, below it (`children`,
// the day picker), its day. The length goes by the run's time when it has one, and the time keeps the
// run's pace. Opens on its own when the page is reached at #edit (Today's Edit, the Week page's drag handle).
export function EditRun({
  action,
  length,
  children,
}: {
  action: (prev: ChangeResult | undefined, form: FormData) => Promise<ChangeResult>;
  /** Undefined for a run that can only move (skipped, or already run). */
  length?: Length;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (window.location.hash === "#edit") sheet.current?.showModal();
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => sheet.current?.showModal()}
        className={`-mr-3 ml-auto ${TEXT_BUTTON}`}
      >
        Edit
      </button>
      <dialog
        ref={sheet}
        aria-labelledby="edit-run"
        // A tap on the backdrop is a tap on the dialog itself, outside its content: that closes it.
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="mx-auto mt-auto mb-0 w-full max-w-md rounded-t-card bg-surface text-ink backdrop:bg-ink/40"
      >
        <div className="flex flex-col gap-6 p-5 pb-8">
          <div className="flex items-center justify-between">
            <h2 id="edit-run" className="text-lg font-semibold">
              Edit run
            </h2>
            <button
              type="button"
              onClick={() => sheet.current?.close()}
              className={`-mr-3 ${TEXT_BUTTON}`}
            >
              Done
            </button>
          </div>
          {/* Keyed by the length, so a saved or reset change starts the stepper from the new one. */}
          {length && <LengthForm key={length.distance_m} action={action} length={length} onSaved={() => sheet.current?.close()} />}
          {children}
        </div>
      </dialog>
    </>
  );
}

function LengthForm({
  action,
  length,
  onSaved,
}: {
  action: (prev: ChangeResult | undefined, form: FormData) => Promise<ChangeResult>;
  length: Length;
  onSaved: () => void;
}) {
  // Close once a change is saved with nothing to say about it; with a warning, stay open to show it.
  const [result, formAction, pending] = useActionState(async (prev: ChangeResult | undefined, form: FormData) => {
    const saved = await action(prev, form);
    if ("warnings" in saved && saved.warnings.length === 0) onSaved();
    return saved;
  }, undefined);
  const { distance_m, duration_s, planned_distance_m, byTime, units } = length;
  const timed = byTime && duration_s !== undefined;
  // The stepper's value as shown: whole minutes, or the distance to one decimal.
  const start = timed ? Math.round(duration_s / 60) : Number(dist(distance_m, units));
  // Steps from where it started, counted whole so a step up and back down is exactly where it began.
  const [steps, setSteps] = useState(0);
  // Steps of 5 minutes from 10, or half a km (or mile) from 1.
  const { step, least } = timed ? { step: 5, least: 10 } : { step: 0.5, least: 1 };
  const value = start + steps * step;
  // Minutes are turned into the distance at the run's pace; the server keeps metres only.
  const metres = timed ? Math.round((distance_m * value * 60) / duration_s) : Math.round(value * METRES[units]);
  const shown = timed ? runTime(value * 60) : `${value.toFixed(1)} ${units}`;
  const warnings = result && "warnings" in result ? result.warnings : [];

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <div>
        <h3 className="font-semibold">Length</h3>
        {planned_distance_m !== undefined && (
          <p className="text-sm text-muted">Plan was {dist(planned_distance_m, units)} {units}.</p>
        )}
      </div>
      <div className="flex items-center gap-2 rounded-button bg-bg p-1">
        <StepButton label="Shorter" disabled={value - step < least} onClick={() => setSteps((n) => n - 1)}>
          <path d="M5 12h14" />
        </StepButton>
        <output aria-live="polite" className="flex-1 text-center text-2xl font-semibold">
          {shown}
        </output>
        <StepButton label="Longer" onClick={() => setSteps((n) => n + 1)}>
          <path d="M12 5v14M5 12h14" />
        </StepButton>
      </div>
      <input type="hidden" name="distance_m" value={metres} />
      <div className="flex gap-2">
        <button type="submit" disabled={pending || steps === 0} className={`flex-1 ${PRIMARY_BUTTON}`}>
          {pending ? "Saving…" : "Save length"}
        </button>
        {planned_distance_m !== undefined && (
          <button
            type="submit"
            name="reset"
            value="1"
            disabled={pending}
            className={`h-12 rounded-button px-4 text-sm font-semibold text-accent active:opacity-70 disabled:opacity-50 ${FOCUS_RING}`}
          >
            Back to plan
          </button>
        )}
      </div>
      {warnings.map((warning) => (
        <p key={warning} className="text-sm text-warning">
          {warning}
        </p>
      ))}
      {result && "error" in result && (
        <p role="alert" className="text-sm text-off-plan">
          {result.error}
        </p>
      )}
    </form>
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
      className={`flex size-12 items-center justify-center rounded-button bg-surface text-ink active:opacity-70 disabled:opacity-40 ${FOCUS_RING}`}
    >
      <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
        {children}
      </svg>
    </button>
  );
}
