import type { ReactNode } from "react";

import { FOCUS_RING } from "@/components/iconButton";
import { dist, METRES, runTime, type Units } from "@/lib/format";

/** What the length stepper starts from: the run as planned now, and the plan's own distance if it was changed. */
export type Length = {
  distance_m: number;
  duration_s?: number;
  planned_distance_m?: number;
  /** Shown and stepped in minutes rather than distance (the user's prefs, for a run with a time). */
  byTime: boolean;
  units: Units;
};

/** A run's length between a shorter and a longer button. `at` is lengthAt's answer for the steps so far. */
export function LengthStepper({ at, onStep }: { at: ReturnType<typeof lengthAt>; onStep: (by: number) => void }) {
  return (
    <div className="flex items-center gap-2 rounded-full bg-soft p-1">
      <StepButton label="Shorter" disabled={!at.canShorten} onClick={() => onStep(-1)}>
        <path d="M5 12h14" />
      </StepButton>
      <output aria-live="polite" className="flex flex-1 items-baseline justify-center gap-2">
        <span className="text-2xl font-semibold tracking-tight">{at.shown}</span>
        {at.backup && <span className="text-sm text-muted">{at.backup}</span>}
      </output>
      <StepButton label="Longer" onClick={() => onStep(1)}>
        <path d="M12 5v14M5 12h14" />
      </StepButton>
    </div>
  );
}

/** The stepper `steps` from the run's length now, or with `fromPlan` from the plan's: in metres, and as shown. */
export function lengthAt({ distance_m, duration_s, planned_distance_m, byTime, units }: Length, steps: number, fromPlan: boolean) {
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
