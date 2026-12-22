"use client";

import { useState } from "react";

import { ChartHeading, PLOT, Scrub, W } from "@/components/charts/Scrub";
import { hoursMinutes, timeOfDay } from "@/lib/format";
import { readingAt, smooth, STAGES, stageTimes, type Measure, type Night, type Reading, type Stage } from "@/lib/night";

const ROW = 30;
const LINE_H = 140;
const PAD = 10;
const AXIS_H = 20;

// One step of the arrow keys through the night.
const KEY_STEP_S = 300;
// Readings further apart than this have a gap between them, not a line.
const GAP_S = 15 * 60;

const STAGE_NAMES: Record<Stage, string> = { awake: "Awake", rem: "REM", light: "Light", deep: "Deep" };

// HRV jumps from one reading to the next, so it takes a longer average than heart rate to show a shape.
const LINES = {
  hrv: { name: "HRV", unit: "ms", step: 10, window_s: 3600, key: "1-hour average" },
  rhr: { name: "Heart rate", unit: "bpm", step: 5, window_s: 1800, key: "30-minute average" },
};

type Scale = (t: number) => number;

/** One measure from falling asleep to waking: HRV or heart rate as a smoothed line, or the sleep stages. */
export function NightChart({ measure, night, timeZone }: { measure: Measure; night: Night; timeZone: string }) {
  const [since, setSince] = useState<number>();
  const { start_s, end_s, stages } = night;
  const readings = measure === "sleep" ? [] : night[measure === "hrv" ? "hrv" : "hr"];
  if (measure === "sleep" ? stages.length === 0 : readings.length === 0) return null;

  const at = since === undefined ? undefined : start_s + since;
  const time = (t: number) => timeOfDay(t, timeZone);
  const x = (t: number) => ((t - start_s) / (end_s - start_s)) * PLOT;

  let value: string | undefined;
  let chart;
  if (measure === "sleep") {
    const stage = at !== undefined ? stages.find(([from, to]) => from <= at && at <= to)?.[2] : undefined;
    value = stage && STAGE_NAMES[stage];
    chart = <Stages stages={stages} x={x} at={at} />;
  } else {
    const { unit, step, window_s } = LINES[measure];
    const line = smooth(readings, window_s);
    const current = at !== undefined ? readingAt(line, at) : undefined;
    value = current && `${Math.round(current[1])} ${unit}`;
    const lowest = measure === "rhr" ? line.reduce((low, r) => (r[1] < low[1] ? r : low)) : undefined;
    chart = <Line readings={readings} line={line} x={x} step={step} at={at} current={current} mark={lowest && { reading: lowest, label: `low ${Math.round(lowest[1])} at ${time(lowest[0])}` }} />;
  }
  const slept = `${time(start_s)} to ${time(end_s)}`;

  return (
    <section className="flex flex-col gap-3 pt-4">
      <ChartHeading title="Through the night">
        {at === undefined ? (
          slept
        ) : (
          <>
            <span className="font-semibold text-ink">{value ?? "-"}</span> at {time(at)}
          </>
        )}
      </ChartHeading>
      <Scrub
        label={`${measure === "sleep" ? "Sleep stage" : LINES[measure].name} through the night`}
        text={at === undefined ? slept : `${value ?? "nothing recorded"} at ${time(at)}`}
        max={end_s - start_s}
        step={KEY_STEP_S}
        at={since}
        rest={0}
        onRead={setSince}
      >
        {chart}
        <Clock start_s={start_s} end_s={end_s} x={x} timeZone={timeZone} />
      </Scrub>
      {measure !== "sleep" && (
        <p className="flex items-center gap-4 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-3 rounded-full bg-accent" />
            {LINES[measure].key}
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-1 rounded-full bg-quiet" />
            each reading
          </span>
        </p>
      )}
    </section>
  );
}

/**
 * The night as one stepped line between the stages, awake at the top and deep at the bottom, each with its
 * total at the end of its row. The row says which stage it is, so the colour doesn't have to.
 */
function Stages({ stages, x, at }: { stages: Night["stages"]; x: Scale; at?: number }) {
  const times = stageTimes(stages);
  const mid = (s: Stage) => (STAGES.indexOf(s) + 0.5) * ROW;
  return (
    <svg role="img" aria-label={STAGES.map((s) => `${STAGE_NAMES[s]} ${hoursMinutes(times[s])}`).join(", ")} viewBox={`0 0 ${W} ${STAGES.length * ROW}`} className="w-full">
      {STAGES.map((s) => (
        <g key={s}>
          <line className="stroke-line" x1={0} x2={PLOT} y1={mid(s)} y2={mid(s)} />
          <text className="fill-muted text-xs" x={W} y={mid(s) - 2} textAnchor="end">
            {STAGE_NAMES[s]}
          </text>
          <text className="fill-ink text-xs font-semibold" x={W} y={mid(s) + 11} textAnchor="end">
            {hoursMinutes(times[s])}
          </text>
        </g>
      ))}
      {stages.map(([from, , s], i) => {
        const before = stages[i - 1];
        // A step only between stretches that meet: a gap in the recording stays a gap.
        return before && from - before[1] < 60 && <line key={from} className="stroke-accent/50" x1={x(from)} x2={x(from)} y1={mid(before[2])} y2={mid(s)} strokeWidth={1.5} />;
      })}
      {stages.map(([from, to, s]) => (
        // Never thinner than a hairline: a minute awake should still show.
        <rect key={from} className="fill-accent" x={x(from)} width={Math.max(3, x(to) - x(from))} y={mid(s) - 5} height={10} rx={2} />
      ))}
      {at !== undefined && <line className="stroke-ink" x1={x(at)} x2={x(at)} y1={0} y2={STAGES.length * ROW} />}
    </svg>
  );
}

/** The smoothed line over faint dots for the readings behind it, broken where the watch has none. */
function Line({
  readings,
  line,
  x,
  step,
  at,
  current,
  mark,
}: {
  readings: Reading[];
  line: Reading[];
  x: Scale;
  step: number;
  at?: number;
  current?: Reading;
  mark?: { reading: Reading; label: string };
}) {
  const values = readings.map(([, v]) => v);
  // Whole steps around the readings, so the scale has round numbers at both ends.
  const lo = Math.floor(Math.min(...values) / step) * step;
  const hi = Math.max(lo + step, Math.ceil(Math.max(...values) / step) * step);
  const y = (v: number) => PAD + ((hi - v) / (hi - lo)) * (LINE_H - 2 * PAD);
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
      {readings.map(([t, v]) => (
        <circle key={t} className="fill-quiet/50" cx={x(t)} cy={y(v)} r={1.5} />
      ))}
      <path d={path} className="fill-none stroke-accent" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
      {mark && at === undefined && (
        <g>
          <circle className="fill-accent stroke-bg" cx={x(mark.reading[0])} cy={y(mark.reading[1])} r={5} strokeWidth={2} />
          <text
            className="fill-ink stroke-bg text-xs font-medium"
            strokeWidth={4}
            paintOrder="stroke"
            // Kept inside the plot when the low comes near either end of the night, and above the line when there's no room below it.
            x={Math.min(PLOT - 52, Math.max(52, x(mark.reading[0])))}
            y={y(mark.reading[1]) + (y(mark.reading[1]) > LINE_H - 22 ? -12 : 19)}
            textAnchor="middle"
          >
            {mark.label}
          </text>
        </g>
      )}
      {at !== undefined && <line className="stroke-ink" x1={x(at)} x2={x(at)} y1={0} y2={LINE_H} />}
      {current && <circle className="fill-accent stroke-bg" cx={x(current[0])} cy={y(current[1])} r={5} strokeWidth={2} />}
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
