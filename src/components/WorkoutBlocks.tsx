import { inRange, type BlockLap, type BlockLaps } from "@/lib/blocks";
import { Pill } from "@/components/Splits";
import {
  blockLabel,
  clock,
  distance,
  duration,
  mainSet,
  paceIn,
  paceTarget,
  perUnit,
  timeAndPace,
  zoneLabel,
  type Units,
} from "@/lib/format";
import type { Block } from "@/lib/plan";

const PACE_WORDS = { fast: "Fast", on: "On", slow: "Slow" };

/** A lap with no target, on one quiet line: "15:05 · 6:33 /km · 140 bpm". */
function lapLine({ lap, pace_s_per_km }: BlockLap, units: Units): string {
  const line = timeAndPace(lap.duration_s, pace_s_per_km, units);
  return lap.avg_hr === null ? line : `${line} · ${lap.avg_hr} bpm`;
}

/** A block's laps judged against its targets: each rep's time, pace and heart rate, with whether it was in range. */
function Reps({ name, laps, units }: { name: string; laps: BlockLap[]; units: Units }) {
  return (
    <table className="mt-2 w-full text-sm">
      <caption className="sr-only">{name}</caption>
      <thead className="text-xs text-muted">
        <tr>
          <th scope="col" className="pb-1 text-left font-medium">{laps.length > 1 ? "Rep" : "Lap"}</th>
          <th scope="col" className="pb-1 text-right font-medium">Time</th>
          <th scope="col" className="pb-1 text-right font-medium">Pace</th>
          <th scope="col" className="pb-1 text-right font-medium">HR</th>
        </tr>
      </thead>
      <tbody>
        {laps.map((rep, n) => (
          <tr key={n} className="border-t border-line">
            <th scope="row" className="py-2 text-left font-medium">{n + 1}</th>
            <td className="py-2 text-right">{clock(rep.lap.duration_s)}</td>
            <td className="py-2 text-right font-semibold">
              {rep.pace_s_per_km !== null ? paceIn(rep.pace_s_per_km, units) : "-"}
              {rep.pace && <Pill label={PACE_WORDS[rep.pace]} onPlan={rep.pace === "on"} />}
            </td>
            <td className="py-2 text-right">
              {rep.lap.avg_hr ?? "-"}
              {rep.hr && <Pill label={rep.hr === "under" ? "Under" : "High"} onPlan={rep.hr === "under"} />}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A block named for the race's pace ("HM pace", "Race pace") and written without one runs at the goal pace. */
export const GOAL_PACE = /^(hm|half|marathon|race|goal) pace$/i;

/** A block's amount: "3 × 11 min", "2.0 km", or for a cool-down with none, "Easy" to finish the run. */
export function amount(block: Block, units: Units): string {
  const one =
    block.distance_m !== undefined ? distance(block.distance_m, units) : block.duration_s !== undefined ? duration(block.duration_s) : "";
  if (block.reps) return one ? `${block.reps} × ${one}` : `${block.reps} ×`;
  return one || "To finish";
}

/** What to hold in a block, on one line: "5:40–5:55 /km, under 175 bpm", "Zone 2", "~5:13 /km, goal pace". */
function targets(block: Block, units: Units, goalPace?: number): string {
  const parts: string[] = [];
  if (block.pace_s_per_km) parts.push(paceTarget(block.pace_s_per_km, units));
  else if (goalPace && GOAL_PACE.test(block.label)) parts.push(`~${paceIn(goalPace, units)} ${perUnit(units)}, goal pace`);
  if (block.zone) parts.push(`${parts.length ? "" : "Easy, "}${zoneLabel(block.zone)}`);
  if (block.hr_ceiling) parts.push(`under ${block.hr_ceiling} bpm`);
  return parts.join(", ");
}

// A workout as it's planned, step by step: the amount in a column on the left, then the step, what to
// hold and the recovery between reps. The main set's name is in the accent, as the part that matters.
function Steps({ blocks, units, goalPace }: { blocks: Block[]; units: Units; goalPace?: number }) {
  const main = mainSet({ blocks });
  return (
    <ol className="divide-y divide-line">
      {blocks.map((block, n) => {
        const target = targets(block, units, goalPace);
        return (
          <li key={n} className="flex gap-3 py-3 first:pt-0 last:pb-0">
            <p className="w-26 shrink-0 font-semibold">{amount(block, units)}</p>
            <div>
              <p className={block === main ? "font-semibold text-accent" : "font-medium"}>{blockLabel(block).name}</p>
              {target && <p className="text-sm text-muted">{target}</p>}
              {block.recovery_s && <p className="text-sm text-muted">{duration(block.recovery_s)} easy jog between reps</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// The plan's blocks, top to bottom. With `matched`, each has what was run under it: a quiet line for
// a lap with no target, a table for reps with one. Without, the plan alone, step by step. `goalPace`
// is the race's pace, for a block that runs at it.
export function WorkoutBlocks({
  blocks,
  matched,
  units,
  goalPace,
}: {
  blocks: Block[];
  matched?: BlockLaps[];
  units: Units;
  goalPace?: number;
}) {
  if (!matched) return <Steps blocks={blocks} units={units} goalPace={goalPace} />;
  return (
    <ol className="divide-y divide-line">
      {blocks.map((block, n) => {
        const { name, detail } = blockLabel(block, units);
        const laps = matched[n].laps;
        const judged = laps.some((l) => inRange(l) !== undefined);
        return (
          <li key={n} className="py-3 first:pt-0 last:pb-0">
            <p className="font-semibold">{name}</p>
            {detail && <p className="text-xs text-muted">Plan: {detail}</p>}
            {judged ? (
              <Reps name={name} laps={laps} units={units} />
            ) : (
              laps.map((lap, rep) => (
                <p key={rep} className="mt-1 text-sm">
                  {laps.length > 1 && <span className="text-muted">Rep {rep + 1}: </span>}
                  {lapLine(lap, units)}
                </p>
              ))
            )}
          </li>
        );
      })}
    </ol>
  );
}
