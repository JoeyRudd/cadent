import { inRange, type BlockLap, type BlockLaps } from "@/lib/blocks";
import { Pill } from "@/components/Splits";
import { blockLabel, clock, paceIn, timeAndPace, type Units } from "@/lib/format";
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

// The plan's blocks, top to bottom. With `matched`, each has what was run under it: a quiet line for
// a lap with no target, a table for reps with one. Without, the plan alone.
export function WorkoutBlocks({ blocks, matched, units }: { blocks: Block[]; matched?: BlockLaps[]; units: Units }) {
  return (
    <ol className="divide-y divide-line">
      {blocks.map((block, n) => {
        const { name, detail } = blockLabel(block, units);
        const laps = matched?.[n].laps ?? [];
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
