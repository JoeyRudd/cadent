import { Laps, Splits } from "@/components/Splits";
import { WorkoutBlocks } from "@/components/WorkoutBlocks";
import { LineChart } from "@/components/charts/LineChart";
import { ZoneTime } from "@/components/charts/ZoneTime";
import type { Details } from "@/lib/activities";
import { matchBlocks, repsSummary } from "@/lib/blocks";
import { km, pace, paceTarget, zoneLabel, type Units } from "@/lib/format";
import { goalPace, type Plan, type Run } from "@/lib/plan";
import { kmSplits, lapKinds, paceRange, paceSeries, runStats, zoneTime, type Recorded } from "@/lib/run";

/** Lowest and highest of `values` with `pad` either side, widened to take in `band`. */
function domainOf(values: number[], pad: number, band?: [number, number]): [number, number] {
  const sorted = [...values].sort((a, b) => a - b);
  // The 5th to 95th percentile: a GPS spike or a sprint for the light shouldn't squash the rest.
  const [lo, hi] = [sorted[Math.floor(sorted.length * 0.05)], sorted[Math.ceil(sorted.length * 0.95) - 1]];
  return [Math.min(lo, band?.[0] ?? lo) - pad, Math.max(hi, band?.[1] ?? hi) + pad];
}

// Everything the watch recorded beyond the tiles, as one section: a row of small figures, pace and heart
// rate along the run, zones, then a workout's laps (its story) ahead of the kilometre splits. Nothing is
// folded away; the parts stand on the page, apart by space.
export function RunData({
  details,
  plan,
  run,
  recorded,
  units,
}: {
  details?: Details;
  plan: Plan;
  run?: Run;
  recorded: Recorded;
  units: Units;
}) {
  // A treadmill run without distance has nothing to draw along.
  if (!details || details.points.length < 2 || details.points.at(-1)!.distance_m <= 0) {
    return (
      <p className="pt-2 text-sm text-muted">
        Splits and charts show up here once Garmin sends this run&apos;s details.
      </p>
    );
  }

  const stats = runStats(details);
  const splits = kmSplits(details.points);
  const full = splits.filter((s) => s.distance_m >= 1000);
  const fastest = full.reduce((a, b) => (b.pace_s_per_km < a.pace_s_per_km ? b : a), full[0]);
  const paces = paceSeries(details.points);
  const paceValues = paces.map(([, v]) => v).filter((v) => v !== null);
  const hrs = details.points.map((p): [number, number | null] => [p.distance_m, p.hr]);
  const hrValues = hrs.map(([, v]) => v).filter((v) => v !== null);
  const hrBand = run?.zone ? plan.zones[run.zone] : undefined;
  const profile = details.points.flatMap((p): [number, number][] => (p.elev_m === null ? [] : [[p.distance_m, p.elev_m]]));

  // The run's own pace target if it has one; for a workout, its reps' pace (shaded on the chart and the laps).
  const runBand = run?.pace_s_per_km !== undefined ? paceRange(run.pace_s_per_km) : undefined;
  const reps = run?.blocks?.find((b) => b.pace_s_per_km);
  const repBand = reps?.pace_s_per_km && paceRange(reps.pace_s_per_km);
  const chartBand = runBand ?? repBand;
  const paceNote = runBand
    ? `Shaded: plan ${paceTarget(run!.pace_s_per_km!)}. Elevation underneath.`
    : repBand
      ? `Shaded: ${reps!.label} reps ${paceTarget(reps!.pace_s_per_km!)}. Elevation underneath.`
      : "No pace target in the plan for this run. Elevation underneath.";
  // A workout's blocks lined up with its laps lead; when they don't fit, the plan goes just above the laps or splits, opened.
  const matched = run?.blocks && matchBlocks(run.blocks, details.laps);
  // A planned workout's laps are judged against its blocks, or plainly not matched: never named from pace as well.
  const kinds = run?.blocks?.length ? undefined : lapKinds(details.laps);
  const unmatched = !!run?.blocks?.length && !matched;
  const hasLaps = details.laps.length > 1;
  const figures = [
    stats.max_hr !== undefined && { label: "Max HR", value: stats.max_hr, unit: "bpm" },
    stats.climb_m !== undefined && { label: "Elevation gain", value: stats.climb_m, unit: "m" },
    stats.cadence_spm !== undefined && { label: "Avg cadence", value: stats.cadence_spm, unit: "spm" },
  ].filter((f) => f !== false);
  const workout = run?.blocks && (
    <Part
      title="Workout"
      note={
        matched
          ? (repsSummary(matched) ?? "Each block next to its laps")
          : hasLaps
            ? `Your ${details.laps.length} laps don't line up with the plan's blocks, so here's the plan, with your laps below.`
            : "Your watch didn't split this run into the workout's blocks, so here's the plan, with your splits below."
      }
    >
      <WorkoutBlocks blocks={run.blocks} matched={matched} units={units} goalPace={goalPace(plan)} />
    </Part>
  );

  return (
    <section aria-labelledby="watch" className="pt-4">
      <h2 id="watch" className="text-lg font-semibold">
        From your watch
      </h2>
      {figures.length > 0 && (
        <dl className="mt-3 grid grid-cols-3 gap-4">
          {figures.map((f) => (
            <div key={f.label}>
              <dt className="text-xs text-muted">{f.label}</dt>
              <dd className="mt-0.5 text-lg font-semibold">
                {f.value} <span className="text-sm font-normal text-muted">{f.unit}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-8 flex flex-col gap-10">
        {matched && workout}

        {paceValues.length > 1 && recorded.pace_s_per_km !== null && (
          <Part title="Pace" note={paceNote}>
            <LineChart
              kind="pace"
              label={`Pace along ${km(details.points.at(-1)!.distance_m)} km${
                fastest ? `, fastest kilometre ${fastest.km} at ${pace(fastest.pace_s_per_km)} per km` : ""
              }.`}
              average={recorded.pace_s_per_km}
              series={paces}
              domain={domainOf(paceValues, 15, chartBand)}
              band={chartBand}
              profile={profile}
            />
          </Part>
        )}

        {hrValues.length > 1 && recorded.avg_hr !== null && (
          <Part
            title="Heart rate"
            note={hrBand && run?.zone ? `Shaded: ${zoneLabel(run.zone)} ${hrBand[0]}-${hrBand[1]}` : undefined}
          >
            <LineChart
              kind="hr"
              label={`Heart rate from ${Math.min(...hrValues)} to ${Math.max(...hrValues)} bpm.`}
              average={recorded.avg_hr}
              series={hrs}
              domain={domainOf(hrValues, 5, hrBand)}
              band={hrBand}
            />
          </Part>
        )}

        {hrValues.length > 1 && (
          <Part title="Time in zones" note="Lowest heart rate on the left">
            <ZoneTime bands={zoneTime(details.points, plan.zones)} planned={run?.zone} />
          </Part>
        )}

        {unmatched && workout}

        {hasLaps && (
          <Part title="Laps" note={kinds ? "Named from their pace" : "As your watch recorded them"}>
            <Laps laps={details.laps} kinds={kinds} target={repBand} />
          </Part>
        )}

        {splits.length > 0 && (
          <Part
            title="Splits"
            note={`${runBand ? "Longer bar is faster, green on target" : "Longer bar is faster"}${
              fastest ? `. Fastest: km ${fastest.km}, ${pace(fastest.pace_s_per_km)}` : ""
            }`}
          >
            <Splits splits={splits} target={runBand} />
          </Part>
        )}
      </div>
    </section>
  );
}

function Part({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-3">
        <h3 className="font-semibold">{title}</h3>
        {note && <p className="text-sm text-muted">{note}</p>}
      </div>
      {children}
    </section>
  );
}
