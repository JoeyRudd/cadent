"use client";

import { useState } from "react";

import { ChartHeading, PLOT, Scrub, W } from "@/components/charts/Scrub";
import { hoursMinutes, shortDayLabel, weekday } from "@/lib/format";
import { rhrNote, sleepNote, type Measure } from "@/lib/night";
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
  const range = measure === "hrv" ? trend.hrv_range : measure === "rhr" ? trend.rhr_range : null;
  // Before there's a week to go on, sleep is set against the average of the nights there are.
  const slept = nights.map((n) => n.sleep_s).filter((v) => v !== null);
  const sleepBase = trend.usual_sleep_s ?? slept.reduce((sum, v) => sum + v, 0) / slept.length;

  const value = at !== undefined ? values[at] : undefined;
  const note = value == null ? undefined : measure === "sleep" ? sleepNote(value, sleepBase) : measure === "rhr" ? rhrNote(value, trend.usual_rhr) : undefined;
  const night = at !== undefined ? shortDayLabel(nights[at].date) : undefined;
  const about =
    measure === "sleep" ? `${trend.usual_sleep_s !== null ? "usual" : "average"} ${hoursMinutes(sleepBase)} h` : range ? `${measure === "hrv" && trend.balanced ? "balanced" : "usual"} ${range.lo}–${range.hi} ${unit}` : "";

  return (
    <section className="flex flex-col gap-3 pt-4">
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
          {measure === "sleep" ? (
            <SleepBars values={values} base={sleepBase} x={x} slot={slot} at={at} />
          ) : (
            <Dots values={values} line={measure === "hrv" ? nights.map((n) => n.hrv_week_ms) : values} range={range} x={x} at={at} />
          )}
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
 * A line over the flat band of what's usual, whose edges are named on the right. For HRV the line is Garmin's
 * 7-night average, which says more than any one night (Plews et al. 2012) and is what its verdict is based
 * on, with the nights as quiet dots; for resting heart rate it joins the nights themselves.
 */
function Dots({ values, line, range, x, at }: { values: Values; line: Values; range: Range | null; x: Scale; at?: number }) {
  const all = [...values, ...line, range?.lo, range?.hi].filter((v) => v != null);
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  // Every night the same would otherwise divide by zero; they then sit mid-chart.
  const y = (v: number) => (hi === lo ? H / 2 : PAD + ((hi - v) / (hi - lo)) * (H - 2 * PAD));
  const own = line === values;
  const end = line.findLastIndex((v) => v !== null);
  const marked = at ?? (own ? values.length - 1 : undefined);
  const edges = range && (y(range.lo) - y(range.hi) >= 12 ? [range.hi, range.lo].map((v) => ({ y: y(v), label: String(v) })) : [{ y: (y(range.lo) + y(range.hi)) / 2, label: `${range.lo}–${range.hi}` }]);

  return (
    <g>
      {range && <rect className="fill-line" x={0} width={PLOT} y={y(range.hi)} height={Math.max(2, y(range.lo) - y(range.hi))} rx={4} />}
      {edges?.map((edge) => (
        <text key={edge.label} className="fill-muted text-xs" x={W} y={edge.y + 4} textAnchor="end">
          {edge.label}
        </text>
      ))}
      {at !== undefined && <line className="stroke-ink" x1={x(at)} x2={x(at)} y1={0} y2={H} />}
      {!own && values.map((v, i) => v !== null && i !== marked && <circle key={i} className="fill-quiet" cx={x(i)} cy={y(v)} r={2.5} />)}
      {line.map((v, i) => {
        const before = line[i - 1];
        return v !== null && before != null && <line key={i} className="stroke-accent" x1={x(i - 1)} x2={x(i)} y1={y(before)} y2={y(v)} strokeWidth={2.5} strokeLinecap="round" />;
      })}
      {own && values.map((v, i) => v !== null && i !== marked && <circle key={i} className="fill-accent stroke-bg" cx={x(i)} cy={y(v)} r={4} strokeWidth={2} />)}
      {!own && at === undefined && end >= 0 && <circle className="fill-accent stroke-bg" cx={x(end)} cy={y(line[end]!)} r={5} strokeWidth={2} />}
      {marked !== undefined && values[marked] !== null && <circle className="fill-accent stroke-bg" cx={x(marked)} cy={y(values[marked])} r={6} strokeWidth={2} />}
    </g>
  );
}

/** Each night's sleep as a bar up or down from the usual; half an hour short or more is in the gentle off-plan colour. */
function SleepBars({ values, base, x, slot, at }: { values: Values; base: number; x: Scale; slot: number; at?: number }) {
  const diffs = values.map((v) => (v === null ? null : v - base));
  const present = diffs.filter((d) => d !== null);
  // Whole hours either way, at least one, so an ordinary week isn't drawn as a dramatic one.
  const up = Math.max(1, Math.ceil(Math.max(...present) / 3600));
  const down = Math.max(1, Math.ceil(-Math.min(...present) / 3600));
  const y = (diff: number) => PAD + ((up * 3600 - diff) / ((up + down) * 3600)) * (H - 2 * PAD);
  const labels = [
    { diff: up * 3600, label: `+${up} h` },
    { diff: 0, label: hoursMinutes(base) },
    { diff: -down * 3600, label: `-${down} h` },
  ];

  return (
    <g>
      {labels.map(({ diff, label }) => (
        <g key={label}>
          <line className={diff === 0 ? "stroke-muted" : "stroke-line"} x1={0} x2={PLOT} y1={y(diff)} y2={y(diff)} />
          <text className={diff === 0 ? "fill-ink text-xs font-semibold" : "fill-muted text-xs"} x={W} y={y(diff) + 4} textAnchor="end">
            {label}
          </text>
        </g>
      ))}
      {diffs.map((d, i) => {
        if (d === null) return null;
        return <rect key={i} className={d <= -1800 ? "fill-off-plan" : "fill-accent"} x={x(i) - slot * 0.3} width={slot * 0.6} y={Math.min(y(d), y(0))} height={Math.max(2, Math.abs(y(d) - y(0)))} rx={2} />;
      })}
      {at !== undefined && <line className="stroke-ink" x1={x(at)} x2={x(at)} y1={0} y2={H} />}
    </g>
  );
}
