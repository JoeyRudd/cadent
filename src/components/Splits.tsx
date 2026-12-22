import type { Lap } from "@/lib/activities";
import { clock, km, pace } from "@/lib/format";
import type { LapKind, Split } from "@/lib/run";

/** Signed metres: 3 → "+3", -2 → "−2", 0 → "0". */
function climb(m: number | null): string {
  if (m === null) return "–";
  return m > 0 ? `+${m}` : m < 0 ? `−${-m}` : "0";
}

// Kilometre splits: pace, heart rate and climb. `target` is the plan's [fast, slow] pace; with one, each
// split says whether it was on it.
export function Splits({ splits, target }: { splits: Split[]; target?: [number, number] }) {
  return (
    <table className="w-full">
      <caption className="sr-only">Kilometre splits</caption>
      <thead className="text-xs text-muted">
        <tr>
          <th scope="col" className="pb-1.5 text-left font-normal">Km</th>
          <th scope="col" className={`pb-1.5 text-right font-normal ${target ? "pr-10" : ""}`}>
            Pace
          </th>
          <th scope="col" className="pb-1.5 text-right font-normal">Heart rate</th>
          <th scope="col" className="pb-1.5 text-right font-normal">Climb</th>
        </tr>
      </thead>
      <tbody>
        {splits.map((split) => {
          // A short last split stays quiet: its pace is too rough to compare.
          const partial = split.distance_m < 1000;
          return (
            <tr key={split.km} className="h-10">
              <th scope="row" className="text-left font-normal text-muted">
                {partial ? km(split.distance_m) : split.km}
              </th>
              <td className={`text-right ${partial ? "text-muted" : "font-semibold"}`}>
                {pace(split.pace_s_per_km)}
                {target && <PaceWord pace_s={partial ? undefined : split.pace_s_per_km} target={target} />}
              </td>
              <td className="text-right">{split.avg_hr ?? "–"}</td>
              <td className="text-right text-muted">{climb(split.elev_change_m)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** A pace against the plan's [fast, slow]. Takes the same room without one, so the paces beside it line up. */
function PaceWord({ pace_s, target: [fast, slow] }: { pace_s?: number; target: [number, number] }) {
  const word = pace_s === undefined ? undefined : pace_s < fast ? "Fast" : pace_s > slow ? "Slow" : "On";
  return <span className="inline-block w-10 text-left">{word && <Pill label={word} onPlan={word === "On"} />}</span>;
}

/** A small on-plan or off-plan word beside a figure: "On", "Slow", "High". Coloured text, no chip. */
export function Pill({ label, onPlan }: { label: string; onPlan: boolean }) {
  return <span className={`ml-1.5 text-xs font-medium ${onPlan ? "text-on-plan" : "text-off-plan"}`}>{label}</span>;
}

const LAP_NAMES: Record<LapKind, string> = {
  "warm-up": "Warm-up",
  rep: "Rep",
  recovery: "Recovery",
  "cool-down": "Cool-down",
};

// Garmin's laps as recorded. For a workout, `kinds` names each one: the reps are bold, and with the
// plan's rep `target` each says whether it was on pace; warm-up, recoveries and cool-down stay quiet.
export function Laps({ laps, kinds, target }: { laps: Lap[]; kinds?: LapKind[]; target?: [number, number] }) {
  let rep = 0;
  return (
    <table className="w-full">
      <caption className="sr-only">Laps</caption>
      <thead className="text-xs text-muted">
        <tr>
          <th scope="col" className="pb-1.5 text-left font-normal">Lap</th>
          <th scope="col" className="pb-1.5 text-right font-normal">Km</th>
          <th scope="col" className="pb-1.5 text-right font-normal">Time</th>
          <th scope="col" className={`pb-1.5 text-right font-normal ${target ? "pr-10" : ""}`}>
            Pace
          </th>
          <th scope="col" className="pb-1.5 text-right font-normal">Heart</th>
        </tr>
      </thead>
      <tbody>
        {laps.map((lap, n) => {
          const kind = kinds?.[n];
          const lapPace = lap.distance_m > 0 ? Math.round(lap.duration_s / (lap.distance_m / 1000)) : undefined;
          const name = kind === "rep" ? `Rep ${++rep}` : kind ? LAP_NAMES[kind] : String(n + 1);
          const quiet = kind !== undefined && kind !== "rep";
          return (
            <tr key={n} className={`h-10 ${quiet ? "text-muted" : ""}`}>
              <th scope="row" className={`text-left ${quiet ? "font-normal" : "font-medium"}`}>
                {name}
              </th>
              <td className="text-right">{km(lap.distance_m)}</td>
              <td className="text-right">{clock(lap.duration_s)}</td>
              <td className={`text-right ${quiet ? "" : "font-semibold"}`}>
                {lapPace !== undefined ? pace(lapPace) : "–"}
                {target && <PaceWord pace_s={kind === "rep" ? lapPace : undefined} target={target} />}
              </td>
              <td className="text-right">{lap.avg_hr ?? "–"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
