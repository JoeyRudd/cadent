"use client";

import { useState } from "react";

import { ChartHeading, PLOT, Scrub, W } from "@/components/charts/Scrub";
import { hoursMinutes, shortDayLabel, weekday } from "@/lib/format";
import { ORDINARY_S, rhrNote, sleepNote, type Measure } from "@/lib/night";
import type { Range, Trend } from "@/lib/wellness";

const H = 120;
const PAD = 10;
const AXIS_H = 20;

type Values = (number | null)[];
type Scale = (i: number) => number;

/**
 * One measure over the last nights, oldest on the left, against one steady reference for what's usual.
 * Reading a night shows its value and how far off usual it was.
 */
export function NightHistory({ measure, trend }: { measure: Measure; trend: Trend }) {
  const [at, setAt] = useState<number>();
  const { nights } = trend;
  const values = nights.map((n) => (measure === "hrv" ? n.hrv_ms : measure === "sleep" ? n.sleep_s : n.rhr));
  if (values.every((v) => v === null)) return null;

  const slot = PLOT / nights.length;
  const x = (i: number) => (i + 0.5) * slot;
  const show = measure === "sleep" ? hoursMinutes : String;
  const unit = { hrv: "ms", sleep: "h", rhr: "bpm" }[measure];
  // Before there's a week to go on, sleep is set against the average of the nights there are.
  const slept = nights.map((n) => n.sleep_s).filter((v) => v !== null);
  const sleepBase = trend.usual_sleep_s ?? slept.reduce((sum, v) => sum + v, 0) / slept.length;
  // For sleep, what sleepNote calls an ordinary night.
  const range =
    measure === "hrv" ? trend.hrv_range : measure === "rhr" ? trend.rhr_range : { lo: sleepBase - ORDINARY_S, hi: sleepBase + ORDINARY_S };
  // For HRV the line is Garmin's 7-night average, which says more than any one night (Plews et al. 2012) and is
  // what its range and verdict are for; the nights themselves are quiet dots.
  const line = measure === "hrv" ? nights.map((n) => n.hrv_week_ms) : values;

  const value = at !== undefined ? values[at] : undefined;
  const note = value == null ? undefined : measure === "sleep" ? sleepNote(value, sleepBase) : measure === "rhr" ? rhrNote(value, trend.usual_rhr) : undefined;
  const night = at !== undefined ? shortDayLabel(nights[at].date) : undefined;
  const drawn = line.filter((v) => v !== null);
  const usual = range && drawn.filter((v) => range.lo <= v && v <= range.hi).length;
  const about = usual === null ? "" : `${usual} of ${drawn.length} in ${measure === "hrv" && trend.balanced ? "balanced" : "usual"} range`;

  return (
    <section className="flex flex-col gap-3">
      <ChartHeading title={`Last ${nights.length} nights`}>
        {at === undefined ? (
          about
        ) : (
          <>
            <span className="font-semibold text-ink">{value != null ? `${show(value)} ${unit}` : "-"}</span>
            {note && <span className={note.good ? "text-on-plan" : "text-off-plan"}> {note.label}</span>} {night}
          </>
        )}
      </ChartHeading>
      <Scrub
        label={`${{ hrv: "HRV", sleep: "Sleep", rhr: "Resting heart rate" }[measure]} by night`}
        text={at === undefined ? about : `${night}: ${value != null ? `${show(value)} ${unit}` : "nothing recorded"}${note ? `, ${note.label}` : ""}`}
        // Each night is one unit wide, read from its middle.
        max={nights.length}
        step={1}
        at={at !== undefined ? at + 0.5 : undefined}
        rest={nights.length - 0.5}
        onRead={(v) => setAt(v === undefined ? undefined : Math.min(nights.length - 1, Math.floor(v)))}
      >
        <svg aria-hidden viewBox={`0 0 ${W} ${H + AXIS_H}`} className="w-full">
          <Dots values={values} line={line} range={range} show={show} x={x} at={at} />
          {nights.map((n, i) => (
            <text key={n.date} className={i === (at ?? nights.length - 1) ? "fill-ink text-xs font-semibold" : "fill-muted text-xs"} x={x(i)} y={H + 14} textAnchor="middle">
              {weekday(n.date)[0]}
            </text>
          ))}
        </svg>
      </Scrub>
      {measure === "hrv" && (
        <p className="flex items-center gap-4 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-3 rounded-full bg-accent" />
            7-night average
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-1.5 rounded-full bg-quiet" />
            single nights
          </span>
        </p>
      )}
    </section>
  );
}

/**
 * A line over the flat band of what's usual, whose edges are named on the right. Points outside the band are
 * hollow. When the line isn't the nights themselves, those are quiet dots behind it.
 */
function Dots({
  values,
  line,
  range,
  show,
  x,
  at,
}: {
  values: Values;
  line: Values;
  range: Range | null;
  show: (v: number) => string;
  x: Scale;
  at?: number;
}) {
  const all = [...values, ...line, range?.lo, range?.hi].filter((v) => v != null);
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  // Every night the same would otherwise divide by zero; they then sit mid-chart.
  const y = (v: number) => (hi === lo ? H / 2 : PAD + ((hi - v) / (hi - lo)) * (H - 2 * PAD));
  const own = line === values;
  const inside = (v: number) => !range || (range.lo <= v && v <= range.hi);
  const end = line.findLastIndex((v) => v !== null);
  const marked = at ?? end;
  const height = range ? y(range.lo) - y(range.hi) : 0;

  return (
    <g>
      {range && (
        <>
          <rect className="fill-soft" x={0} width={PLOT} y={y(range.hi)} height={Math.max(2, height)} rx={Math.min(10, height / 2)} />
          <g className="fill-muted text-xs" textAnchor="end">
            {height >= 12 ? (
              <>
                <text x={W} y={y(range.hi) + 4}>
                  {show(range.hi)}
                </text>
                {height >= 28 && (
                  <text x={W} y={(y(range.lo) + y(range.hi)) / 2 + 4}>
                    usual
                  </text>
                )}
                <text x={W} y={y(range.lo) + 4}>
                  {show(range.lo)}
                </text>
              </>
            ) : (
              <text x={W} y={(y(range.lo) + y(range.hi)) / 2 + 4}>
                {show(range.lo)}–{show(range.hi)}
              </text>
            )}
          </g>
        </>
      )}
      {at !== undefined && <line className="stroke-ink" x1={x(at)} x2={x(at)} y1={0} y2={H} />}
      {!own && values.map((v, i) => v !== null && <circle key={i} className={i === at ? "fill-ink" : "fill-quiet"} cx={x(i)} cy={y(v)} r={i === at ? 4 : 2.5} />)}
      {line.map((v, i) => {
        const before = line[i - 1];
        return v !== null && before != null && <line key={i} className="stroke-accent" x1={x(i - 1)} x2={x(i)} y1={y(before)} y2={y(v)} strokeWidth={2.5} strokeLinecap="round" />;
      })}
      {own &&
        line.map(
          (v, i) => v !== null && i !== marked && <circle key={i} className={inside(v) ? "fill-accent" : "fill-surface stroke-accent"} cx={x(i)} cy={y(v)} r={inside(v) ? 3.5 : 4.5} strokeWidth={2.5} />,
        )}
      {(own || at === undefined) && marked >= 0 && line[marked] !== null && (
        <circle
          className={inside(line[marked]) ? "fill-accent stroke-surface" : "fill-surface stroke-accent"}
          cx={x(marked)}
          cy={y(line[marked])}
          r={6.5}
          strokeWidth={3}
        />
      )}
    </g>
  );
}
