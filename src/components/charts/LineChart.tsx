"use client";

import { useId, useMemo, useState } from "react";

import { km, pace } from "@/lib/format";

// Drawing space; the SVG scales to the page's width. The plot runs edge to edge, with the value labels
// in a narrow gutter on the right and the kilometres below.
const W = 320;
const H = 172;
const LEFT = 0;
const BOTTOM = 20;
const TOP = 8;
const RIGHT = 32;

// One step of the arrow keys along the run.
const KEY_STEP_M = 100;

const FORMAT = {
  // Ticks every 15 s of pace or 10 bpm, doubled until there are at most three.
  pace: { value: (v: number) => pace(v), unit: "/km", step: 15 },
  hr: { value: (v: number) => String(v), unit: "bpm", step: 10 },
};

/** Round values inside [lo, hi]: 5:15, 6:00, 6:45 rather than 5:14, 6:09, 7:03. At most three. */
function niceTicks(lo: number, hi: number, step: number): number[] {
  while ((hi - lo) / step > 2) step *= 2;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  return ticks;
}

/**
 * A value along the run's distance: pace (faster at the top) or heart rate. Drag a finger, hover a
 * mouse, or use the arrow keys (Home/End for the ends, Escape for the average) to read any point.
 * `band` shades the plan's target; `profile` draws the elevation underneath, quietly, on the same
 * distance axis.
 */
export function LineChart({
  kind,
  label,
  average,
  series,
  domain,
  band,
  profile,
}: {
  kind: "pace" | "hr";
  /** What the chart shows, in words, for screen readers. */
  label: string;
  /** The run's average, shown above the chart until you pick a point. */
  average: number;
  series: [number, number | null][];
  domain: [number, number];
  band?: [number, number];
  profile?: [number, number][];
}) {
  const [at, setAt] = useState<number>();
  const fade = useId();
  const format = FORMAT[kind];
  const distance = series.at(-1)?.[0] ?? 0;
  const [lo, hi] = domain;

  const { x, y, clampY } = scales(kind, lo, hi, distance);
  // The paths only change with the run, not with the point being read, so a drag redraws just the cursor.
  const { line, area } = useMemo(() => paths(series, scales(kind, lo, hi, series.at(-1)?.[0] ?? 0)), [series, kind, lo, hi]);
  const base = H - BOTTOM;

  const ticks = niceTicks(lo, hi, format.step);
  const kmTicks = Array.from({ length: Math.floor(distance / 1000) }, (_, n) => (n + 1) * 1000).filter(
    // Fewer labels on a long run so they don't collide.
    (d) => distance < 12000 || d % 2000 === 0,
  );

  const sample = at === undefined ? undefined : nearest(series, at);

  function pick(clientX: number, box: DOMRect) {
    const f = ((clientX - box.left) / box.width) * W;
    setAt(Math.min(distance, Math.max(0, ((f - LEFT) / (W - LEFT - RIGHT)) * distance)));
  }

  return (
    <div>
      <p className="text-sm text-muted" aria-live="polite">
        <span className="text-2xl font-semibold text-ink">{format.value(sample?.[1] ?? average)}</span> {format.unit}
        <span className="ml-2">{sample?.[1] != null ? `at ${km(sample[0])} km` : "avg"}</span>
      </p>
      <svg
        role="img"
        aria-label={`${label} Use the arrow keys, Home and End, or drag to read a point.`}
        tabIndex={0}
        viewBox={`0 0 ${W} ${H}`}
        className="mt-2 w-full cursor-crosshair touch-pan-y select-none rounded-button outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent"
        onPointerDown={(e) => {
          // Keep the drag while the finger strays off the chart.
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e.clientX, e.currentTarget.getBoundingClientRect());
        }}
        onPointerMove={(e) => {
          // A mouse reads on hover; a finger or pen only while pressed.
          if (e.pointerType === "mouse" || e.buttons > 0) pick(e.clientX, e.currentTarget.getBoundingClientRect());
        }}
        // A finger's last point stays after lifting; a mouse leaving returns to the average.
        onPointerLeave={(e) => e.pointerType === "mouse" && setAt(undefined)}
        onKeyDown={(e) => {
          if (e.key === "Escape") return setAt(undefined);
          const next = {
            ArrowRight: (d = 0) => d + KEY_STEP_M,
            ArrowLeft: (d = 0) => d - KEY_STEP_M,
            Home: () => 0,
            End: () => distance,
          }[e.key];
          if (next === undefined) return;
          e.preventDefault();
          setAt((d) => Math.min(distance, Math.max(0, next(d))));
        }}
      >
        <defs>
          <linearGradient id={fade} x1={0} x2={0} y1={0} y2={1} className="text-accent">
            <stop offset="0%" stopColor="currentColor" stopOpacity={0.22} />
            <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
          </linearGradient>
        </defs>

        {band && (
          <g>
            <rect
              className="fill-accent-soft"
              x={LEFT}
              width={W - LEFT - RIGHT}
              y={Math.min(clampY(band[0]), clampY(band[1]))}
              height={Math.abs(clampY(band[1]) - clampY(band[0]))}
            />
            {/* The soft fill is close to the page in both themes; thin edges keep the band visible. */}
            {band.map((v) => (
              <line key={v} className="stroke-accent/40" x1={LEFT} x2={W - RIGHT} y1={clampY(v)} y2={clampY(v)} />
            ))}
          </g>
        )}
        {profile && profile.length > 1 && <Profile profile={profile} x={x} />}

        {ticks.map((v) => (
          <g key={v}>
            <line className="stroke-line" x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} strokeDasharray="2 4" />
            <text className="fill-muted text-xs" x={W} y={y(v) + 4} textAnchor="end">
              {format.value(v)}
            </text>
          </g>
        ))}
        <line className="stroke-line" x1={LEFT} x2={W - RIGHT} y1={base} y2={base} />
        <text className="fill-muted text-xs" x={W - 2} y={H - 4} textAnchor="end">
          km
        </text>
        {kmTicks.map((d) => (
          <text key={d} className="fill-muted text-xs" x={x(d)} y={H - 4} textAnchor="middle">
            {d / 1000}
          </text>
        ))}

        <path d={area} fill={`url(#${fade})`} />
        <path d={line} className="fill-none stroke-accent" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />

        {sample?.[1] != null && (
          <g>
            <line className="stroke-quiet" x1={x(sample[0])} x2={x(sample[0])} y1={TOP} y2={base} />
            <circle className="fill-accent stroke-surface" cx={x(sample[0])} cy={clampY(sample[1])} r={5} strokeWidth={2} />
          </g>
        )}
      </svg>
    </div>
  );
}

/** Elevation as a quiet filled shape along the bottom third of the chart. */
function Profile({ profile, x }: { profile: [number, number][]; x: (d: number) => number }) {
  const elevations = profile.map(([, e]) => e);
  const [min, max] = [Math.min(...elevations), Math.max(...elevations)];
  const base = H - BOTTOM;
  const height = (H - TOP - BOTTOM) / 3;
  const y = (e: number) => base - (max > min ? ((e - min) / (max - min)) * height : 0);
  const top = profile.map(([d, e]) => `L${x(d).toFixed(1)} ${y(e).toFixed(1)}`).join("");
  return <path className="fill-line/70" d={`M${x(profile[0][0])} ${base}${top}L${x(profile[profile.length - 1][0])} ${base}Z`} />;
}

/** The sample closest to `distance` that has a value. */
function nearest(series: [number, number | null][], distance: number): [number, number | null] | undefined {
  let best: [number, number | null] | undefined;
  for (const sample of series) {
    if (sample[1] === null) continue;
    if (!best || Math.abs(sample[0] - distance) < Math.abs(best[0] - distance)) best = sample;
  }
  return best;
}

/** Where a distance and a value sit on the chart. Pace is drawn faster-up, so a smaller number sits higher. */
function scales(kind: "pace" | "hr", lo: number, hi: number, distance: number) {
  const x = (d: number) => LEFT + (d / distance) * (W - LEFT - RIGHT);
  const y = (v: number) => {
    const f = (v - lo) / (hi - lo);
    return TOP + (kind === "pace" ? f : 1 - f) * (H - TOP - BOTTOM);
  };
  return { x, y, clampY: (v: number) => y(Math.min(hi, Math.max(lo, v))) };
}

/** The line, broken where there's no value (stopped), and under each stretch a fill down to the axis. */
function paths(series: [number, number | null][], { x, clampY }: ReturnType<typeof scales>): { line: string; area: string } {
  const base = H - BOTTOM;
  let line = "";
  let area = "";
  let first: number | undefined;
  let last = 0;
  const close = () => {
    if (first !== undefined) area += `L${x(last).toFixed(1)} ${base}L${x(first).toFixed(1)} ${base}Z`;
    first = undefined;
  };
  for (const [d, v] of series) {
    if (v === null) {
      close();
      continue;
    }
    const point = `${x(d).toFixed(1)} ${clampY(v).toFixed(1)}`;
    line += `${first === undefined ? "M" : "L"}${point}`;
    area += `${first === undefined ? "M" : "L"}${point}`;
    first ??= d;
    last = d;
  }
  close();
  return { line, area };
}
