"use client";

import { useState } from "react";

import { hoursMinutes, timeOfDay } from "@/lib/format";
import { readingAt, STAGES, stageTimes, type Night, type Reading, type Stage } from "@/lib/night";

// Drawing space, the same width for all three charts so a moment sits at the same place in each. The plot
// runs from the left edge to a gutter for the labels on the right.
const W = 320;
const RIGHT = 40;
const PLOT = W - RIGHT;
const ROW = 20;
const LINE_H = 84;
const PAD = 8;
const AXIS_H = 18;

// One step of the arrow keys through the night.
const KEY_STEP_S = 300;
// Readings further apart than this have a gap between them, not a line.
const GAP_S = 15 * 60;

// The accent from light to full with depth; awake is grey. The row and its name carry the stage, not the colour.
const LOOK: Record<Stage, { name: string; fill: string; swatch: string }> = {
  awake: { name: "Awake", fill: "fill-quiet", swatch: "bg-quiet" },
  rem: { name: "REM", fill: "fill-accent/50", swatch: "bg-accent/50" },
  light: { name: "Light", fill: "fill-accent/70", swatch: "bg-accent/70" },
  deep: { name: "Deep", fill: "fill-accent", swatch: "bg-accent" },
};

type Scale = (t: number) => number;

/**
 * Last night from falling asleep to waking: sleep stages, heart rate and HRV one above the other on the same
 * clock. Drag a finger, hover a mouse, or use the arrow keys (Home/End for the ends, Escape to let go) to
 * read all three at one moment.
 */
export function NightChart({ night, timeZone }: { night: Night; timeZone: string }) {
  const [at, setAt] = useState<number>();
  const { start_s, end_s, stages, hr, hrv } = night;
  if (stages.length === 0 && hr.length === 0 && hrv.length === 0) return null;

  const time = (t: number) => timeOfDay(t, timeZone);
  const x = (t: number) => ((t - start_s) / (end_s - start_s)) * PLOT;
  const clamp = (t: number) => Math.min(end_s, Math.max(start_s, t));
  const pick = (clientX: number, box: DOMRect) => setAt(clamp(start_s + (((clientX - box.left) / box.width) * W * (end_s - start_s)) / PLOT));

  const reading = at !== undefined;
  const stage = reading ? stages.find(([from, to]) => from <= at && at <= to)?.[2] : undefined;
  const [hrAt, hrvAt] = [hr, hrv].map((readings) => (reading ? readingAt(readings, at) : undefined));
  const lowest = hr.reduce<Reading | undefined>((low, r) => (!low || r[1] < low[1] ? r : low), undefined);
  const moment = reading ? [time(at), stage && LOOK[stage].name, hrAt && `${hrAt[1]} bpm`, hrvAt && `HRV ${hrvAt[1]} ms`].filter(Boolean).join(", ") : undefined;

  return (
    <section className="flex flex-col gap-4 pt-4">
      <div>
        <h2 className="font-semibold">Through the night</h2>
        <p className="text-sm text-muted">
          {time(start_s)} to {time(end_s)}. Drag across to read any moment.
        </p>
      </div>

      {stages.length > 0 && <StageTotals stages={stages} />}

      <div
        role="slider"
        tabIndex={0}
        aria-label="Moment of the night"
        aria-valuemin={start_s}
        aria-valuemax={end_s}
        aria-valuenow={at ?? start_s}
        aria-valuetext={moment ?? `${time(start_s)} to ${time(end_s)}`}
        className="flex cursor-crosshair touch-pan-y select-none flex-col gap-4 rounded-button outline-offset-4 focus-visible:outline-2 focus-visible:outline-accent"
        onPointerDown={(e) => {
          // Keep the drag while the finger strays off the charts.
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e.clientX, e.currentTarget.getBoundingClientRect());
        }}
        onPointerMove={(e) => {
          // A mouse reads on hover; a finger or pen only while pressed.
          if (e.pointerType === "mouse" || e.buttons > 0) pick(e.clientX, e.currentTarget.getBoundingClientRect());
        }}
        // A finger's last point stays after lifting; a mouse leaving lets go.
        onPointerLeave={(e) => e.pointerType === "mouse" && setAt(undefined)}
        // Scrolling the page from here isn't reading a moment.
        onPointerCancel={() => setAt(undefined)}
        onKeyDown={(e) => {
          if (e.key === "Escape") return setAt(undefined);
          const next = {
            ArrowRight: (t = start_s) => t + KEY_STEP_S,
            ArrowLeft: (t = start_s) => t - KEY_STEP_S,
            Home: () => start_s,
            End: () => end_s,
          }[e.key];
          if (next === undefined) return;
          e.preventDefault();
          setAt((t) => clamp(next(t)));
        }}
      >
        {stages.length > 0 && (
          <div>
            <Heading label="Sleep stages" value={reading ? (stage ? LOOK[stage].name : "–") : undefined} at={reading ? time(at) : undefined} />
            <Stages stages={stages} x={x} at={at} />
          </div>
        )}
        {hr.length > 0 && (
          <div>
            <Heading label="Heart rate" value={reading ? (hrAt ? `${hrAt[1]} bpm` : "–") : `${range(hr)} bpm`} at={reading ? time(at) : undefined} />
            <Line readings={hr} x={x} step={5} at={at} current={hrAt} mark={lowest} />
          </div>
        )}
        {hrv.length > 0 && (
          <div>
            <Heading label="HRV" value={reading ? (hrvAt ? `${hrvAt[1]} ms` : "–") : `${range(hrv)} ms`} at={reading ? time(at) : undefined} />
            <Line readings={hrv} x={x} step={10} at={at} current={hrvAt} />
          </div>
        )}
        <Clock start_s={start_s} end_s={end_s} x={x} timeZone={timeZone} />
      </div>

      {(lowest || hrv.length > 0) && (
        <p className="text-sm text-muted">
          {lowest && `Your heart rate was lowest at ${time(lowest[0])}: ${lowest[1]} bpm. `}
          {hrv.length > 0 && "HRV jumps around from one reading to the next, so go by the night's average, not a single dip."}
        </p>
      )}
    </section>
  );
}

/** Time in each stage and its share of the night, deepest first. */
function StageTotals({ stages }: { stages: Night["stages"] }) {
  const times = stageTimes(stages);
  const total = STAGES.reduce((sum, s) => sum + times[s], 0);
  return (
    <dl className="grid grid-cols-4 gap-2">
      {STAGES.toReversed().map((s) => (
        <div key={s}>
          <dt className="flex items-center gap-1.5 text-xs text-muted">
            <span aria-hidden className={`size-2 rounded-full ${LOOK[s].swatch}`} />
            {LOOK[s].name}
          </dt>
          <dd className="font-semibold">
            {hoursMinutes(times[s])} <span className="text-xs font-normal text-muted">{Math.round((times[s] / total) * 100)}%</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function range(readings: Reading[]): string {
  const values = readings.map(([, v]) => v);
  return `${Math.min(...values)} to ${Math.max(...values)}`;
}

/** A chart's name, and on the right its range over the night or its value at the moment being read. */
function Heading({ label, value, at }: { label: string; value?: string; at?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <p className="font-medium">{label}</p>
      <p className="text-muted">
        {value && <span className={at ? "font-semibold text-ink" : ""}>{value}</span>}
        {at && ` at ${at}`}
      </p>
    </div>
  );
}

/** Each stretch of sleep as a block in its stage's row, awake at the top and deep at the bottom. */
function Stages({ stages, x, at }: { stages: Night["stages"]; x: Scale; at?: number }) {
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${STAGES.length * ROW}`} className="mt-2 w-full">
      {STAGES.map((s, row) => (
        <g key={s}>
          <line className="stroke-line" x1={0} x2={PLOT} y1={(row + 0.5) * ROW} y2={(row + 0.5) * ROW} />
          <text className="fill-muted text-xs" x={W} y={(row + 0.5) * ROW + 4} textAnchor="end">
            {LOOK[s].name}
          </text>
        </g>
      ))}
      {stages.map(([from, to, s]) => {
        // Never thinner than a hairline: a minute awake should still show.
        const block = { x: x(from), width: Math.max(1.5, x(to) - x(from)), y: STAGES.indexOf(s) * ROW + 3, height: ROW - 6, rx: 2 };
        return (
          <g key={from}>
            {/* The lighter stages are see-through: this keeps the row's line from showing in them. */}
            <rect {...block} className="fill-bg" />
            <rect {...block} className={LOOK[s].fill} />
          </g>
        );
      })}
      {at !== undefined && <line className="stroke-ink" x1={x(at)} x2={x(at)} y1={0} y2={STAGES.length * ROW} />}
    </svg>
  );
}

/** Readings as a line on a scale that fits them, broken where the watch has none. `mark` gets a dot. */
function Line({ readings, x, step, at, current, mark }: { readings: Reading[]; x: Scale; step: number; at?: number; current?: Reading; mark?: Reading }) {
  const values = readings.map(([, v]) => v);
  // Whole steps around the readings, so the scale has round numbers at both ends.
  const lo = Math.floor(Math.min(...values) / step) * step;
  const hi = Math.max(lo + step, Math.ceil(Math.max(...values) / step) * step);
  const y = (v: number) => PAD + ((hi - v) / (hi - lo)) * (LINE_H - 2 * PAD);
  const path = readings
    .map(([t, v], i) => `${i > 0 && t - readings[i - 1][0] <= GAP_S ? "L" : "M"}${x(t).toFixed(1)} ${y(v).toFixed(1)}`)
    .join("");

  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${LINE_H}`} className="mt-1 w-full">
      {[hi, lo].map((v) => (
        <g key={v}>
          <line className="stroke-line" x1={0} x2={PLOT} y1={y(v)} y2={y(v)} />
          <text className="fill-muted text-xs" x={W} y={y(v) + 4} textAnchor="end">
            {v}
          </text>
        </g>
      ))}
      <path d={path} className="fill-none stroke-accent" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {mark && at === undefined && <circle className="fill-accent stroke-bg" cx={x(mark[0])} cy={y(mark[1])} r={5} strokeWidth={2} />}
      {at !== undefined && <line className="stroke-ink" x1={x(at)} x2={x(at)} y1={0} y2={LINE_H} />}
      {current && <circle className="fill-accent stroke-bg" cx={x(current[0])} cy={y(current[1])} r={5} strokeWidth={2} />}
    </svg>
  );
}

/** The hours under the charts: every second one, "12 AM", "2 AM". */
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
    <svg aria-hidden viewBox={`0 0 ${W} ${AXIS_H}`} className="-mt-3 w-full">
      {ticks.map((t) => (
        <text key={t} className="fill-muted text-xs" x={x(t)} y={12} textAnchor="middle">
          {hour.format(new Date(t * 1000))}
        </text>
      ))}
    </svg>
  );
}
