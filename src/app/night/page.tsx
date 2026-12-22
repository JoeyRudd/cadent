import { connection } from "next/server";
import { Suspense } from "react";

import { BackLink } from "@/components/BackLink";
import { Arrow } from "@/components/Chevron";
import { NightChart } from "@/components/charts/NightChart";
import { ICON_BUTTON } from "@/components/iconButton";
import { BADGES } from "@/components/Readiness";
import { Tile, Verdict, type Tone } from "@/components/Tile";
import { hoursMinutes, shortDayLabel, weekday } from "@/lib/format";
import type { Night } from "@/lib/night";
import { localDate } from "@/lib/plan";
import { verifySession } from "@/lib/session";
import { addDays } from "@/lib/week";
import { nightOn, readinessOn, usualRange, wellnessBetween, type HrvStatus, type Readiness, type Wellness } from "@/lib/wellness";

// How many nights the trend shows: two weeks, enough to see a dip against the usual.
const NIGHTS = 14;

export default function NightPage() {
  return (
    <main className="mx-auto max-w-md px-5 py-7">
      <Suspense fallback={<NightPlaceholder />}>
        <Night />
      </Suspense>
    </main>
  );
}

/** Empty blocks the size of the header, verdict, tiles and trend, so the page doesn't jump. */
function NightPlaceholder() {
  return (
    <div aria-hidden="true" className="space-y-3">
      <div className="h-11" />
      <div className="h-12" />
      <div className="h-24" />
      <div className="h-96" />
    </div>
  );
}

// What Garmin's HRV status means for today, said gently: only a balanced night is a clear go.
const VERDICTS: Record<HrvStatus, { tone: Tone; body: string }> = {
  BALANCED: { tone: "on", body: "Your HRV is in its usual range. Train as planned." },
  UNBALANCED: {
    tone: "off",
    body: "Your HRV is outside its usual range. Go by feel: run as planned if you feel good, and keep easy runs easy.",
  },
  LOW: { tone: "off", body: "Your HRV is below its usual range. If you also feel tired, make today an easier day." },
  POOR: { tone: "off", body: "Your HRV is well below its usual range. An easy run or a rest day is the kinder choice today." },
};

function verdict(readiness: Readiness | undefined): { tone: Tone; title: string; body: string } {
  if (!readiness) {
    return {
      tone: "plain",
      title: "Nothing from last night yet",
      body: "Garmin hasn't sent last night's sleep and HRV. Sync from Today, or check the watch was worn overnight.",
    };
  }
  if (!readiness.status) {
    return { tone: "plain", title: "No verdict yet", body: "Garmin is still learning your usual HRV." };
  }
  return { ...VERDICTS[readiness.status], title: BADGES[readiness.status].label };
}

/** "+3 bpm", "-40 min": a difference with its sign. */
function signed(diff: number, unit: string): string {
  return `${diff < 0 ? "-" : "+"}${Math.abs(diff)} ${unit}`;
}

// Reads the clock and the database, so it renders per request instead of at build time.
async function Night() {
  await connection();
  const user = await verifySession();
  const day = localDate(new Date(), user.timeZone);
  // The trend's nights and the week before the first of them, for each night's usual.
  const rows = nightsBefore(user.id, day);
  const readiness = readinessOn(rows, day);
  const nights = Array.from({ length: NIGHTS }, (_, i) => {
    const date = addDays(day, i - NIGHTS + 1);
    return rows.find((r) => r.date === date) ?? { date, hrv_ms: null, hrv_week_ms: null, hrv_status: null, sleep_s: null, rhr: null, hrv_low_ms: null, hrv_high_ms: null };
  });
  const night = nightDetail(user.id, day);
  const sleepDiff =
    readiness?.sleep_s != null && readiness.usual_sleep_s != null ? Math.round((readiness.sleep_s - readiness.usual_sleep_s) / 60) : undefined;
  const rhrDiff = readiness?.rhr != null && readiness.usual_rhr != null ? readiness.rhr - readiness.usual_rhr : undefined;
  // Garmin's balanced range as of the latest night that has one.
  const baselineNight = nights.findLast((n) => n.hrv_low_ms !== null && n.hrv_high_ms !== null);
  const balanced = baselineNight && { lo: baselineNight.hrv_low_ms!, hi: baselineNight.hrv_high_ms! };

  return (
    <>
      <header className="flex items-center gap-3">
        <BackLink href="/" label="Back" className={ICON_BUTTON}>
          <Arrow />
        </BackLink>
        <div>
          <h1 className="text-xl font-semibold">Last night</h1>
          <p className="text-sm text-muted">
            {weekday(addDays(day, -1))} night into {shortDayLabel(day)}
          </p>
        </div>
      </header>

      <div className="mt-4 space-y-3">
        <Verdict {...verdict(readiness)} />

        {readiness && (
          <div className="grid grid-cols-3 gap-3 px-1">
            <Tile
              label="HRV"
              value={readiness.hrv_ms !== null ? String(readiness.hrv_ms) : undefined}
              unit="ms"
              plan={readiness.hrv_week_ms !== null ? `avg ${readiness.hrv_week_ms}` : undefined}
            />
            <Tile
              label="Sleep"
              value={readiness.sleep_s !== null ? hoursMinutes(readiness.sleep_s) : undefined}
              unit="h"
              plan={readiness.usual_sleep_s !== null ? `usual ${hoursMinutes(readiness.usual_sleep_s)}` : undefined}
              // Half an hour either way is an ordinary night.
              note={sleepDiff !== undefined && Math.abs(sleepDiff) >= 30 && { label: signed(sleepDiff, "min"), onPlan: sleepDiff > 0 }}
            />
            <Tile
              label="Resting HR"
              value={readiness.rhr !== null ? String(readiness.rhr) : undefined}
              unit="bpm"
              plan={readiness.usual_rhr !== null ? `usual ${readiness.usual_rhr}` : undefined}
              // A few beats up is noise; five or more over the usual is worth noticing.
              note={rhrDiff !== undefined && rhrDiff !== 0 && { label: signed(rhrDiff, "bpm"), onPlan: rhrDiff < 5 }}
            />
          </div>
        )}

        {night && <NightChart key={night.start_s} night={night} timeZone={user.timeZone} />}

        {nights.some((n) => n.hrv_ms !== null || n.sleep_s !== null || n.rhr !== null) && (
          <section className="flex flex-col gap-5 pt-4">
            <div>
              <h2 className="font-semibold">Last {NIGHTS} nights</h2>
              <p className="text-sm text-muted">
                {readiness ? "Last night is the larger teal dot on the right; the" : "The"} shaded band is your usual range, once there are three nights to go on. For HRV, the line is Garmin&apos;s 7-night average{balanced ? " and the band its balanced range: inside it, Garmin says balanced." : ", the one its verdict uses."}
              </p>
            </div>
            <Trend
              label="HRV"
              unit="ms"
              nights={nights.map((n) => n.hrv_ms)}
              average={nights.map((n) => n.hrv_week_ms)}
              balanced={balanced}
              show={String}
            />
            <Trend label="Sleep" unit="h" nights={nights.map((n) => n.sleep_s)} show={hoursMinutes} />
            <Trend label="Resting heart rate" unit="bpm" nights={nights.map((n) => n.rhr)} show={String} />
          </section>
        )}
      </div>
    </>
  );
}

/** The trend's nights and the week before them. A database error shows the empty state rather than failing. */
function nightsBefore(userId: string, day: string): Wellness[] {
  try {
    return wellnessBetween(userId, addDays(day, -NIGHTS - 6), day);
  } catch (error) {
    console.error("Couldn't read wellness", error);
    return [];
  }
}

/** How last night went hour by hour. Undefined before a sync has fetched it, or on a database error. */
function nightDetail(userId: string, day: string): Night | undefined {
  try {
    return nightOn(userId, day);
  } catch (error) {
    console.error("Couldn't read the night", error);
    return undefined;
  }
}

// Drawing space; the SVG scales to the page's width. R leaves room for last night's dot at the edges.
const W = 280;
const H = 48;
const R = 4;

/**
 * One measure night by night as dots, oldest on the left, over a shaded band for the usual range. The scale
 * fits the nights and the band rather than starting at zero: a dot is read by its place against the band,
 * not by its height, so a 78 vs 90 ms night isn't drawn as four times the difference. Last night's dot is
 * larger and the accent; the rest are muted, which still reads on the page. A missing night leaves a gap.
 * `average`, where given, is drawn as a line: Garmin's rolling 7-night HRV, which says more than any one
 * night (Plews et al. 2012) and is what its verdict is based on. `balanced`, where Garmin has one, is its own
 * range for that average and replaces the usual range as the band, so the chart agrees with Garmin's verdict.
 */
function Trend({
  label,
  unit,
  nights,
  average,
  balanced,
  show,
}: {
  label: string;
  unit: string;
  nights: (number | null)[];
  average?: (number | null)[];
  balanced?: { lo: number; hi: number };
  show: (value: number) => string;
}) {
  const values = nights.filter((v): v is number => v !== null);
  const averages = average?.filter((v): v is number => v !== null) ?? [];
  if (values.length === 0) return null;
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const last = nights.at(-1);
  const lastAverage = average?.at(-1);
  // Garmin's balanced range, or the 7 nights before last night, the same window as the tiles' usual.
  const band = balanced ?? usualRange(nights.slice(-8, -1));
  const word = balanced ? "balanced" : "usual";
  // The drawing's domain: every night and the whole band.
  const [lo, hi] = [Math.min(min, band?.lo ?? min, ...averages), Math.max(max, band?.hi ?? max, ...averages)];
  const x = (i: number) => R + (i * (W - 2 * R)) / (nights.length - 1);
  // Every night the same would otherwise divide by zero; they then sit mid-chart.
  const y = (v: number) => (hi === lo ? H / 2 : H - R - ((v - lo) / (hi - lo)) * (H - 2 * R));
  const range = (a: number, b: number) => `${show(a)} to ${show(b)}`;

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-sm text-muted">
          {band ? `${word} ${range(band.lo, band.hi)}` : range(min, max)} {unit}
        </span>
      </figcaption>
      <svg
        role="img"
        aria-label={`${label} over the last ${nights.length} nights: from ${range(min, max)} ${unit}${
          band ? `, ${balanced ? "Garmin's balanced range" : "usually"} ${range(band.lo, band.hi)}` : ""
        }${last != null ? `, last night ${show(last)}` : ""}${
          lastAverage != null ? `, 7-night average ${show(lastAverage)}` : ""
        }.`}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
      >
        {band && (
          <rect x={0} y={y(band.hi)} width={W} height={Math.max(2, y(band.lo) - y(band.hi))} rx={3} className="fill-line" />
        )}
        {average && averages.length > 0 && <path d={line(average, x, y)} className="fill-none stroke-accent" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />}
        {nights.map((v, i) => {
          if (v === null) return null;
          const isLast = i === nights.length - 1;
          return <circle key={i} cx={x(i)} cy={y(v)} r={isLast ? R : 2.5} className={isLast ? "fill-accent" : "fill-muted"} />;
        })}
      </svg>
    </figure>
  );
}

/** An SVG path through the values, lifting the pen over a missing night; a lone value after a gap draws as a dot. */
function line(values: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  return values
    .map((v, i) => (v === null ? "" : i > 0 && values[i - 1] !== null ? `L${x(i)} ${y(v)}` : `M${x(i)} ${y(v)} l0 0`))
    .join(" ");
}
