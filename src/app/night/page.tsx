import { connection } from "next/server";
import { Suspense } from "react";

import { HeroWords, type Tone } from "@/components/Hero";
import { LoadingNight } from "@/components/Loading";
import { NightMeasures } from "@/components/NightMeasures";
import { Page, Sheet, Top } from "@/components/Page";
import { BADGES } from "@/components/Readiness";
import { shortDayLabel, weekday } from "@/lib/format";
import type { Night } from "@/lib/night";
import { localDate } from "@/lib/plan";
import { verifySession } from "@/lib/session";
import { addDays } from "@/lib/week";
import { nightOn, readinessOn, trendOn, wellnessBetween, type HrvStatus, type Readiness, type Wellness } from "@/lib/wellness";

// How many nights the trend shows: two weeks, enough to see a dip against the usual.
const NIGHTS = 14;

export default function NightPage() {
  return (
    <Page>
      <Suspense fallback={<LoadingNight />}>
        <Night />
      </Suspense>
    </Page>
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

// Reads the clock and the database, so it renders per request instead of at build time.
async function Night() {
  await connection();
  const user = await verifySession();
  const day = localDate(new Date(), user.timeZone);
  // The trend's nights.
  const rows = nightsBefore(user.id, day);
  const readiness = readinessOn(rows, day);
  const trend = trendOn(rows, day, NIGHTS);
  const night = nightDetail(user.id, day);

  const { tone, title, body } = verdict(readiness);

  return (
    <>
      <Top back={{ href: "/", label: "Back" }} title={`${weekday(addDays(day, -1))} night into ${shortDayLabel(day)}`}>
        {/* The words say it was a good night; only an off one takes a colour. */}
        <HeroWords over="Last night" title={title} tone={tone === "off" ? "off" : "plain"} details={[body]} />
      </Top>
      <Sheet className="md:grid-cols-2 md:gap-12">
        {trend.nights.some((n) => n.hrv_ms !== null || n.sleep_s !== null || n.rhr !== null) && (
          <NightMeasures key={day} trend={trend} night={night} timeZone={user.timeZone} />
        )}
      </Sheet>
    </>
  );
}

/** The trend's nights. A database error shows the empty state rather than failing. */
function nightsBefore(userId: string, day: string): Wellness[] {
  try {
    return wellnessBetween(userId, addDays(day, 1 - NIGHTS), day);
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
