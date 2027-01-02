"use client";

import { Segmented } from "@/components/ChoicePicker";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/iconButton";
import { Stepper } from "@/components/Stepper";
import { dist, duration, METRES, paceIn, perUnit, type Units } from "@/lib/format";
import type { Block } from "@/lib/plan";
import { KIND_LABELS, without } from "@/lib/stepedit";
import { stepKind, stepTotals, type Paces, type StepKind } from "@/lib/steps";

const range = (from: number, to: number, by: number) => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, n) => from + n * by);

// What a step's wheels offer: finer for a short step than a long one.
const SECONDS = [...range(10, 60, 10), ...range(75, 120, 15), ...range(150, 600, 30), ...range(660, 10800, 60)];
const TENTHS = [...range(1, 10, 1), ...range(12, 30, 2), ...range(35, 420, 5)];
const PACES = range(150, 600, 5);
const BEATS = range(100, 210, 1);
const ZONES = ["z1", "z2", "z3", "z4", "z5"];

const KINDS = (Object.keys(KIND_LABELS) as StepKind[]).map((value) => ({ value, label: KIND_LABELS[value].charAt(0).toUpperCase() + KIND_LABELS[value].slice(1) }));

type End = "time" | "distance" | "lap";
type Target = "none" | "zone" | "pace" | "hr";

const endOf = (step: Block): End => (step.lap_button ? "lap" : step.distance_m !== undefined ? "distance" : "time");
const targetOf = (step: Block): Target => (step.pace_s_per_km ? "pace" : step.zone ? "zone" : step.hr_ceiling ? "hr" : "none");
const nearest = (options: number[], value: number) => options.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a));

/** One step's kind, end and target. `between` is the recovery between repeats, which only has a length. */
export function StepSheet({
  step,
  between,
  paces,
  units,
  onChange,
  onDuplicate,
  onDelete,
  onDone,
}: {
  step: Block;
  between?: boolean;
  paces: Paces;
  units: Units;
  onChange: (step: Block) => void;
  onDuplicate?: () => void;
  onDelete: () => void;
  onDone: () => void;
}) {
  const metres = TENTHS.map((n) => Math.round((n / 10) * METRES[units]));
  const end = endOf(step);
  const target = targetOf(step);

  function endAfter(picked: End) {
    const kept = without(step, "distance_m", "duration_s", "lap_button");
    const byDistance = step.distance_m !== undefined;
    const sum = stepTotals([step], paces);
    if (picked === "distance") onChange({ ...kept, distance_m: byDistance ? step.distance_m : nearest(metres, sum.distance_m) });
    else onChange({ ...kept, duration_s: byDistance ? nearest(SECONDS, sum.duration_s) : step.duration_s, ...(picked === "lap" && { lap_button: true }) });
  }

  function aimFor(picked: Target) {
    const kept = without(step, "zone", "pace_s_per_km", "hr_ceiling");
    if (picked === "zone") onChange({ ...kept, zone: "z2" });
    else if (picked === "pace") {
      const low = nearest(PACES, paces.easy * 0.85);
      onChange({ ...kept, pace_s_per_km: [low, low + 15] });
    } else if (picked === "hr") onChange({ ...kept, hr_ceiling: step.hr_ceiling ?? 165 });
    else onChange(kept);
  }

  const showPace = (pace: number) => `${paceIn(pace, units)} ${perUnit(units)}`;
  const [fast, slow] = step.pace_s_per_km ?? [0, 0];

  return (
    <>
      {!between && <Segmented legend="Kind of step" name="step-kind" options={KINDS} value={stepKind(step.label)} onPick={(kind) => onChange({ ...step, label: KIND_LABELS[kind] })} />}
      <section className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold">Ends after</h3>
        <Segmented<End>
          legend="Ends after"
          name="step-end"
          options={[{ value: "time", label: "Time" }, { value: "distance", label: "Distance" }, ...(between ? [] : [{ value: "lap" as const, label: "Lap button" }])]}
          value={end}
          onPick={endAfter}
        />
        {step.distance_m !== undefined ? (
          <Stepper label="Distance" value={step.distance_m} options={metres} show={(m) => `${dist(m, units)} ${units}`} less="Shorter" more="Longer" onPick={(distance_m) => onChange({ ...step, distance_m })} />
        ) : (
          <Stepper label={end === "lap" ? "About how long" : "Time"} value={step.duration_s ?? 0} options={SECONDS} show={duration} less="Shorter" more="Longer" onPick={(duration_s) => onChange({ ...step, duration_s })} />
        )}
        {end === "lap" && <p className="text-sm text-muted">You press the lap button to finish. This is a guess, so the total still adds up.</p>}
      </section>
      {!between && (
        <section className="flex flex-col gap-3">
          <h3 className="text-lg font-semibold">Target</h3>
          <Segmented<Target>
            legend="Target"
            name="step-target"
            options={[{ value: "none", label: "None" }, { value: "zone", label: "Zone" }, { value: "pace", label: "Pace" }, { value: "hr", label: "Heart" }]}
            value={target}
            onPick={aimFor}
          />
          {target === "zone" && <Segmented legend="Heart rate zone" name="step-zone" options={ZONES.map((value) => ({ value, label: value.slice(1) }))} value={step.zone} onPick={(zone) => onChange({ ...step, zone })} />}
          {target === "pace" && (
            <>
              <p className="text-sm text-muted">Between</p>
              <Stepper label="Fastest pace" value={fast} options={PACES} show={showPace} less="Faster" more="Slower" onPick={(pace) => onChange({ ...step, pace_s_per_km: [pace, Math.max(pace, slow)] })} />
              <p className="text-sm text-muted">and</p>
              <Stepper label="Slowest pace" value={slow} options={PACES} show={showPace} less="Faster" more="Slower" onPick={(pace) => onChange({ ...step, pace_s_per_km: [Math.min(pace, fast), pace] })} />
            </>
          )}
          {step.hr_ceiling !== undefined && (
            <>
              <p className="text-sm text-muted">Stay under</p>
              <Stepper label="Heart rate limit" value={step.hr_ceiling} options={BEATS} show={(bpm) => `${bpm} bpm`} less="Lower" more="Higher" onPick={(hr_ceiling) => onChange({ ...step, hr_ceiling })} />
            </>
          )}
        </section>
      )}
      <div className={`grid gap-2.5 ${onDuplicate ? "grid-cols-2" : ""}`}>
        {onDuplicate && (
          <button type="button" onClick={onDuplicate} className={`cursor-pointer ${SECONDARY_BUTTON}`}>
            Duplicate
          </button>
        )}
        <button type="button" onClick={onDelete} className={`cursor-pointer ${SECONDARY_BUTTON}`}>
          Delete
        </button>
      </div>
      <button type="button" onClick={onDone} className={`shrink-0 cursor-pointer ${PRIMARY_BUTTON}`}>
        Done
      </button>
    </>
  );
}
