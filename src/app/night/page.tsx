import { connection } from "next/server";
import { Suspense } from "react";

import { BackLink } from "@/components/BackLink";
import { Arrow } from "@/components/Chevron";
import { ICON_BUTTON } from "@/components/iconButton";
import { BADGES } from "@/components/Readiness";
import { Banner, Tile, type Tone } from "@/components/Tile";
import { hoursMinutes, shortDayLabel, weekday } from "@/lib/format";
import { localDate } from "@/lib/plan";
import { verifySession } from "@/lib/session";
import { addDays } from "@/lib/week";
import { readinessOn, usual, wellnessBetween, type HrvStatus, type Readiness, type Wellness } from "@/lib/wellness";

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

/** Empty blocks the size of the header, banner, tiles and trend, so the page doesn't jump. */
function NightPlaceholder() {
  return (
    <div aria-hidden="true" className="space-y-3">
      <div className="h-11" />
      <div className="h-20 rounded-card bg-surface" />
      <div className="h-56 rounded-card bg-surface" />
      <div className="h-80 rounded-card bg-surface" />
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
    return { tone: "plain", title: "Last night", body: "Garmin is still learning your usual HRV, so there's no verdict yet." };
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
    return rows.find((r) => r.date === date) ?? { date, hrv_ms: null, hrv_week_ms: null, hrv_status: null, sleep_s: null, rhr: null };
  });
  const sleepDiff =
    readiness?.sleep_s != null && readiness.usual_sleep_s != null ? Math.round((readiness.sleep_s - readiness.usual_sleep_s) / 60) : undefined;
  const rhrDiff = readiness?.rhr != null && readiness.usual_rhr != null ? readiness.rhr - readiness.usual_rhr : undefined;

  return (
    <>
      <header className="flex items-center gap-3">
        <BackLink href="/" label="Back" className={ICON_BUTTON}>
          <Arrow />
        </BackLink>
        <div>
          <h1 className="text-xl font-bold">Last night</h1>
          <p className="text-sm text-muted">
            {weekday(addDays(day, -1))} night into {shortDayLabel(day)}
          </p>
        </div>
      </header>

      <div className="mt-4 space-y-3">
        <Banner {...verdict(readiness)} />

        {readiness && (
          <div className="grid grid-cols-3 gap-2">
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
              pill={sleepDiff !== undefined && Math.abs(sleepDiff) >= 30 && { label: signed(sleepDiff, "min"), onPlan: sleepDiff > 0 }}
            />
            <Tile
              label="Resting HR"
              value={readiness.rhr !== null ? String(readiness.rhr) : undefined}
              unit="bpm"
              plan={readiness.usual_rhr !== null ? `usual ${readiness.usual_rhr}` : undefined}
              // A few beats up is noise; five or more over the usual is worth noticing.
              pill={rhrDiff !== undefined && rhrDiff !== 0 && { label: signed(rhrDiff, "bpm"), onPlan: rhrDiff < 5 }}
            />
          </div>
        )}

        {nights.some((n) => n.hrv_ms !== null || n.sleep_s !== null || n.rhr !== null) && (
          <section className="flex flex-col gap-5 rounded-card border border-line bg-surface p-4.5">
            <div>
              <h2 className="font-semibold">Last {NIGHTS} nights</h2>
              <p className="text-sm text-muted">
                {readiness ? "Last night is the teal bar on the right; the" : "The"} dashed line is your usual.
              </p>
            </div>
            <Trend label="HRV" unit="ms" nights={nights.map((n) => n.hrv_ms)} show={String} />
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

// Drawing space; the SVG scales to the card's width.
const W = 280;
const H = 48;
const GAP = 4;

/**
 * One measure night by night as bars, oldest on the left, against a dashed line at the usual. Last night's
 * bar is the accent; the rest are quieter but still 3:1 against the card. A missing night leaves a gap.
 */
function Trend({
  label,
  unit,
  nights,
  show,
}: {
  label: string;
  unit: string;
  nights: (number | null)[];
  show: (value: number) => string;
}) {
  const values = nights.filter((v): v is number => v !== null);
  if (values.length === 0) return null;
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  // Bars start below the lowest night, so a small change still shows as a difference in height.
  const floor = lo - (hi - lo || hi * 0.1) * 0.5;
  const width = (W - GAP * (nights.length - 1)) / nights.length;
  const last = nights.at(-1);
  const typical = usual(nights.slice(0, -1));
  // `|| 1`: every night at 0 would otherwise divide by zero.
  const y = (v: number) => H - Math.max(3, ((v - floor) / (hi - floor || 1)) * H);

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-sm text-muted">
          {show(lo)} to {show(hi)} {unit}
        </span>
      </figcaption>
      <svg
        role="img"
        aria-label={`${label} over the last ${nights.length} nights: from ${show(lo)} to ${show(hi)} ${unit}${
          last != null ? `, last night ${show(last)}` : ""
        }.`}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
      >
        {nights.map((v, i) => {
          if (v === null) return null;
          return (
            <rect
              key={i}
              x={i * (width + GAP)}
              y={y(v)}
              width={width}
              height={H - y(v)}
              rx={3}
              className={i === nights.length - 1 ? "fill-accent" : "fill-quiet"}
            />
          );
        })}
        {typical !== null && (
          <line x1={0} x2={W} y1={y(typical)} y2={y(typical)} className="stroke-ink" strokeWidth={1.5} strokeDasharray="4 4" />
        )}
      </svg>
    </figure>
  );
}
