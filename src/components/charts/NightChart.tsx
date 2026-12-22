"use client";

import { useId, useState } from "react";

import { ChartHeading, PLOT, Scrub, W } from "@/components/charts/Scrub";
import { hoursMinutes, timeOfDay } from "@/lib/format";
import { readingAt, smooth, stageTimes, type Measure, type Night, type Reading, type Stage } from "@/lib/night";

const BAR_H = 44;
const LINE_H = 122;
// Above and below the line: the side its marked point is on needs room for the label.
const PAD = 8;
const LABEL_PAD = 26;
const AXIS_H = 20;

// One step of the arrow keys through the night.
const KEY_STEP_S = 300;
// Readings further apart than this have a gap between them, not a line.
const GAP_S = 15 * 60;

const STAGE_NAMES: Record<Stage, string> = { awake: "Awake", rem: "REM", light: "Light", deep: "Deep" };

// Deepest first, the order they matter in, darkest to lightest.
const STAGE_COLOURS: [stage: Stage, fill: string, swatch: string][] = [
  ["deep", "fill-stage-deep", "bg-stage-deep"],
  ["rem", "fill-stage-rem", "bg-stage-rem"],
  ["light", "fill-stage-light", "bg-stage-light"],
  ["awake", "fill-surface", "bg-surface ring-1 ring-quiet ring-inset"],
];

// HRV jumps from one reading to the next, so it takes a longer average than heart rate to show a shape.
// The night's highest HRV and lowest heart rate are the good ends, and the ones marked.
const LINES = {
  hrv: { name: "HRV", unit: "ms", step: 10, window_s: 3600, mark: "highest" },
  rhr: { name: "Heart rate", unit: "bpm", step: 5, window_s: 1800, mark: "lowest" },
} as const;

type Scale = (t: number) => number;

/** One measure from falling asleep to waking: HRV or heart rate as a smoothed line, or the sleep stages as one bar. */
export function NightChart({ measure, night, timeZone }: { measure: Measure; night: Night; timeZone: string }) {
  const [since, setSince] = useState<number>();
  const { start_s, end_s, stages } = night;
  const readings = measure === "sleep" ? [] : night[measure === "hrv" ? "hrv" : "hr"];
  if (measure === "sleep" ? stages.length === 0 : readings.length === 0) return null;

  const at = since === undefined ? undefined : start_s + since;
  const time = (t: number) => timeOfDay(t, timeZone);
  // The bar has no scale to label at the side, so it takes the whole width.
  const width = measure === "sleep" ? W : PLOT;
  const x = (t: number) => ((t - start_s) / (end_s - start_s)) * width;

  let value: string | undefined;
  let about: string;
  let chart;
  if (measure === "sleep") {
    const stage = at !== undefined ? stages.find(([from, to]) => from <= at && at <= to)?.[2] : undefined;
    const { awake, ...asleep } = stageTimes(stages);
    value = stage && STAGE_NAMES[stage];
    about = `${hoursMinutes(asleep.deep + asleep.rem + asleep.light)} asleep, ${hoursMinutes(awake)} awake`;
    chart = <Stages stages={stages} x={x} at={at} />;
  } else {
    const { unit, step, window_s, mark } = LINES[measure];
    const line = smooth(readings, window_s);
    const current = at !== undefined ? readingAt(line, at) : undefined;
    const best = line.reduce((a, b) => ((mark === "highest" ? b[1] > a[1] : b[1] < a[1]) ? b : a));
    value = current && `${Math.round(current[1])} ${unit}`;
    about = `${mark === "highest" ? "Highest" : "Lowest"} at ${time(best[0])}`;
    chart = <Line line={line} x={x} step={step} at={at} current={current} best={best} above={mark === "highest"} unit={unit} />;
  }

  return (
    <section className="flex flex-col gap-3">
      <ChartHeading title="Through the night">
        {at === undefined ? (
          about
        ) : (
          <>
            <span className="font-semibold text-ink">{value ?? "-"}</span> at {time(at)}
          </>
        )}
      </ChartHeading>
      <Scrub
        label={`${measure === "sleep" ? "Sleep stage" : LINES[measure].name} through the night`}
        text={at === undefined ? about : `${value ?? "nothing recorded"} at ${time(at)}`}
        max={end_s - start_s}
        step={KEY_STEP_S}
        at={since}
        rest={0}
        width={width}
        onRead={setSince}
      >
        {chart}
        <Clock start_s={start_s} end_s={end_s} x={x} timeZone={timeZone} />
      </Scrub>
      {measure === "sleep" && <StageTotals stages={stages} />}
    </section>
  );
}

/** The night as one bar, each stretch in its stage's colour and the time awake left open. */
function Stages({ stages, x, at }: { stages: Night["stages"]; x: Scale; at?: number }) {
  const clip = useId();
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${BAR_H + 4}`} className="w-full">
      <clipPath id={clip}>
        <rect y={2} width={W} height={BAR_H} rx={14} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        {/* What the watch has nothing for. */}
        <rect className="fill-soft" y={2} width={W} height={BAR_H} />
        {stages.map(([from, to, s]) => (
          // Never thinner than a hairline: a minute awake should still show.
          <rect key={from} className={STAGE_COLOURS.find(([stage]) => stage === s)![1]} x={x(from)} width={Math.max(1.5, x(to) - x(from) + 0.3)} y={2} height={BAR_H} />
        ))}
      </g>
      <rect className="fill-none stroke-quiet/60" x={0.5} y={2.5} width={W - 1} height={BAR_H - 1} rx={13.5} />
      {at !== undefined && (
        <g>
          {/* Edged in the page's colour, so it shows over the dark stages as well as the light. */}
          <line className="stroke-surface" x1={x(at)} x2={x(at)} y1={0} y2={BAR_H + 4} strokeWidth={4} />
          <line className="stroke-ink" x1={x(at)} x2={x(at)} y1={0} y2={BAR_H + 4} strokeWidth={1.5} />
        </g>
      )}
    </svg>
  );
}

/** The bar's key, with how long each stage came to. */
function StageTotals({ stages }: { stages: Night["stages"] }) {
  const times = stageTimes(stages);
  return (
    <dl className="grid grid-cols-4 gap-2">
      {STAGE_COLOURS.map(([stage, , swatch]) => (
        <div key={stage} className="flex flex-col-reverse">
          <dt className="flex items-center gap-1.5 text-xs text-muted">
            <span aria-hidden className={`size-2.5 rounded-full ${swatch}`} />
            {STAGE_NAMES[stage]}
          </dt>
          <dd className="text-lg font-semibold">{hoursMinutes(times[stage])}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The smoothed line, broken where the watch has no readings, with the night's best point named. */
function Line({
  line,
  x,
  step,
  at,
  current,
  best,
  above,
  unit,
}: {
  line: Reading[];
  x: Scale;
  step: number;
  at?: number;
  current?: Reading;
  best: Reading;
  /** The best point is the highest, so its label goes above it. */
  above: boolean;
  unit: string;
}) {
  const values = line.map(([, v]) => v);
  // Whole steps around the line, so the scale has round numbers at both ends.
  const lo = Math.floor(Math.min(...values) / step) * step;
  const hi = Math.max(lo + step, Math.ceil(Math.max(...values) / step) * step);
  const [top, bottom] = above ? [LABEL_PAD, PAD] : [PAD, LABEL_PAD];
  const y = (v: number) => top + ((hi - v) / (hi - lo)) * (LINE_H - top - bottom);
  const path = line.map(([t, v], i) => `${i > 0 && t - line[i - 1][0] <= GAP_S ? "L" : "M"}${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join("");

  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${LINE_H}`} className="w-full">
      {[hi, lo].map((v) => (
        <g key={v}>
          <line className="stroke-line" x1={0} x2={PLOT} y1={y(v)} y2={y(v)} />
          <text className="fill-muted text-xs" x={W} y={y(v) + 4} textAnchor="end">
            {v}
          </text>
        </g>
      ))}
      <path d={path} className="fill-none stroke-accent" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
      {at === undefined && (
        <g>
          <circle className="fill-accent stroke-surface" cx={x(best[0])} cy={y(best[1])} r={6.5} strokeWidth={3} />
          <text
            className="fill-ink stroke-surface text-sm font-semibold"
            strokeWidth={4}
            paintOrder="stroke"
            // Kept inside the plot when it comes near either end of the night.
            x={Math.min(PLOT - 24, Math.max(24, x(best[0])))}
            y={y(best[1]) + (above ? -12 : 22)}
            textAnchor="middle"
          >
            {Math.round(best[1])} {unit}
          </text>
        </g>
      )}
      {at !== undefined && <line className="stroke-ink" x1={x(at)} x2={x(at)} y1={0} y2={LINE_H} />}
      {current && <circle className="fill-accent stroke-surface" cx={x(current[0])} cy={y(current[1])} r={5} strokeWidth={2} />}
    </svg>
  );
}

/** The hours under the chart: every second one, "12 AM", "2 AM". */
function Clock({ start_s, end_s, x, timeZone }: { start_s: number; end_s: number; x: Scale; timeZone: string }) {
  const hour = new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone });
  const ticks = [];
  // Quarter-hour steps: some time zones sit 30 or 45 minutes off GMT, so their hours do too.
  for (let t = Math.ceil(start_s / 900) * 900; t <= end_s; t += 900) {
    const [h, rest] = timeOfDay(t, timeZone).split(":");
    // Clear of the left edge, where the label would be cut off.
    if (rest.startsWith("00") && Number(h) % 2 === 0 && x(t) > 14) ticks.push(t);
  }
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${AXIS_H}`} className="w-full">
      {ticks.map((t) => (
        <text key={t} className="fill-muted text-xs" x={x(t)} y={14} textAnchor="middle">
          {hour.format(new Date(t * 1000))}
        </text>
      ))}
    </svg>
  );
}
