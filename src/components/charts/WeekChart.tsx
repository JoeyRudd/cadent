"use client";

import { useState } from "react";

import { PLOT, Scrub, W } from "@/components/charts/Scrub";
import { shortDate, type Units } from "@/lib/format";
import { gridFromZero } from "@/lib/week";

const H = 118;
const PAD = 10;
const AXIS_H = 20;
// Room for a dot at both ends of the plot.
const EDGE = 6;

/** One week on the chart, its distance in the user's units. */
export type ChartWeek = { start: string; value: number; planned: boolean };

/**
 * Distance week by week, from zero: solid for weeks gone by, dotted for the plan from this week on. `shown`
 * is the week the page is about, marked larger. Reading a week shows its distance.
 */
export function WeekChart({ weeks, shown, thisWeek, units }: { weeks: ChartWeek[]; shown: string; thisWeek: string; units: Units }) {
  const [at, setAt] = useState<number>();
  const grid = gridFromZero(Math.max(...weeks.map((w) => w.value)));
  const top = grid[grid.length - 1];
  const slot = (PLOT - 2 * EDGE) / Math.max(1, weeks.length - 1);
  const x = (i: number) => EDGE + i * slot;
  const y = (v: number) => PAD + (1 - v / top) * (H - 2 * PAD);
  const points = (from: number, to: number) => weeks.slice(from, to).map((w, i) => `${x(from + i).toFixed(1)},${y(w.value).toFixed(1)}`).join(" ");

  const current = weeks.findIndex((w) => w.start === shown);
  const firstPlanned = weeks.findIndex((w) => w.planned);
  const ran = firstPlanned === -1 ? weeks.length : firstPlanned;
  const name = (i: number) => (weeks[i].start === thisWeek ? "This week" : shortDate(weeks[i].start));
  // The week the page is about, with an end or the middle where there's room beside it.
  const labels = [0, Math.floor((weeks.length - 1) / 2), weeks.length - 1].filter((i) => Math.abs(i - current) >= 3);
  const words = (i: number) => `${weeks[i].value.toFixed(1)} ${units}${weeks[i].planned ? " planned" : ""}`;

  return (
    <div className="flex max-w-md flex-col gap-2">
      <div className="flex justify-between gap-3 text-sm text-muted">
        <h2>{units === "km" ? "Km" : "Miles"} per week</h2>
        <p>
          {at === undefined ? (
            "Dotted is planned"
          ) : (
            <>
              <span className="font-semibold text-ink">{words(at)}</span>, {name(at).replace("This", "this")}
            </>
          )}
        </p>
      </div>
      <Scrub
        label="Distance by week"
        text={`${name(at ?? current)}: ${words(at ?? current)}`}
        max={Math.max(1, weeks.length - 1)}
        step={1}
        at={at}
        rest={current}
        onRead={(v) => setAt(v === undefined ? undefined : Math.min(weeks.length - 1, Math.round(v)))}
      >
        <svg aria-hidden viewBox={`0 0 ${W} ${H + AXIS_H}`} className="w-full">
          {grid.map((v) => (
            <g key={v}>
              <line className="stroke-line" x1={0} x2={PLOT} y1={y(v)} y2={y(v)} />
              <text className="fill-muted text-xs" x={W} y={y(v) + 4} textAnchor="end">
                {v === top ? `${v} ${units}` : v}
              </text>
            </g>
          ))}
          {at !== undefined && <line className="stroke-ink" x1={x(at)} x2={x(at)} y1={0} y2={H - PAD} />}
          <polyline
            points={points(Math.max(0, ran - 1), weeks.length)}
            className="fill-none stroke-quiet"
            strokeWidth={2}
            strokeDasharray="0.1 5"
            strokeLinecap="round"
          />
          <polyline points={points(0, ran)} className="fill-none stroke-accent" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          {weeks.map((w, i) => {
            const big = i === current;
            // Filled once it's been run, hollow while it's only planned.
            const look = !w.planned ? `fill-accent ${big ? "stroke-bg" : "stroke-none"}` : `fill-bg ${big ? "stroke-accent" : "stroke-quiet"}`;
            return <circle key={w.start} className={look} cx={x(i)} cy={y(w.value)} r={big ? (w.planned ? 5 : 6.5) : 3} strokeWidth={big ? 2.5 : 1.8} />;
          })}
          {[...labels, current].map((i) => (
            <text
              key={i}
              className={i === current ? "fill-ink text-xs font-semibold" : "fill-muted text-xs"}
              x={i === 0 ? 0 : i === weeks.length - 1 ? PLOT : x(i)}
              y={H + 14}
              textAnchor={i === 0 ? "start" : i === weeks.length - 1 ? "end" : "middle"}
            >
              {name(i)}
            </text>
          ))}
        </svg>
      </Scrub>
    </div>
  );
}
