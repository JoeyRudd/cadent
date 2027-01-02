// Plans written by any AI, or a coach. The runner copies the instructions into a chat, pastes the whole answer
// back, and the plan found in it becomes a draft (drafts.ts): nothing changes until they apply it. What's pasted
// is only ever read as data (planfile.ts). Server-only.

import { activitiesBetween, dbPath } from "./activities";
import { flat } from "./draftplan";
import { createDraft, type Draft, type DraftError } from "./drafts";
import { paceIn } from "./format";
import { allSessions, type Plan, type Run } from "./plan";
import { MAX_PLAN_CHARS, planFile, readPlan, RUN_TYPES } from "./planfile";
import { savedLayers } from "./plans";
import { MAX_RATIO, MIN_DISTANCE_M, WINDOW_DAYS } from "./rules";
import { addDays, isRun, paceOf } from "./week";

/** The user's plan as they see it, as a plan file: a backup, or to share. Importing it gives the same plan. Undefined without a plan. */
export function exportPlan(userId: string, file = dbPath()): string | undefined {
  const layers = savedLayers(userId, file);
  return layers && planFile(flat(layers));
}

/** The whole format in one small plan: a workout with a repeat, a run by time, and a lift. Shown to the AI. */
export const EXAMPLE: Plan = {
  name: "Example half marathon plan",
  race: { date: "2027-05-02", distance_m: 21097, goal_time_s: 6600 },
  zones: {},
  weeks: [
    {
      index: 1,
      start: "2027-01-04",
      cutback: false,
      sessions: [
        { date: "2027-01-05", kind: "run", type: "easy", distance_m: 8000, duration_s: 3120, zone: "z2" },
        {
          date: "2027-01-06",
          kind: "run",
          type: "intervals",
          distance_m: 9700,
          blocks: [
            { label: "warm-up", distance_m: 2000, zone: "z2", lap_button: true },
            { label: "threshold", reps: 3, duration_s: 480, pace_s_per_km: [330, 345], recovery_s: 60 },
            {
              label: "repeat",
              reps: 4,
              steps: [
                { label: "fast", distance_m: 200, pace_s_per_km: [280, 300] },
                { label: "recovery", distance_m: 200 },
              ],
            },
            { label: "cool-down", duration_s: 600, zone: "z2" },
          ],
        },
        { date: "2027-01-07", kind: "lift", name: "Upper" },
        { date: "2027-01-09", kind: "run", type: "long", distance_m: 10500 },
      ],
    },
  ],
};

/** What the instructions tell the AI beyond the plan and the race. Both are off unless the runner turns them on, since the text goes to another company. */
export type Sharing = {
  recentRuns?: boolean;
  /** Heart-rate zones and limits, and the heart rates of the recent runs. */
  heartRate?: boolean;
};

const RECENT_RUNS = 10;
const RECENT_DAYS = 42;

/** A run or plan as JSON text without its heart-rate limits. */
const withoutHr = (value: unknown) => JSON.stringify(value, (key, v) => (key === "hr_ceiling" ? undefined : v));

function recentLines(userId: string, today: string, heartRate: boolean, file: string): string[] {
  return activitiesBetween(userId, addDays(today, -RECENT_DAYS), today, file)
    .filter(isRun)
    .slice(-RECENT_RUNS)
    .map((a) => {
      const pace = paceOf(a.distance_m, a.duration_s);
      return [
        `- ${a.date}: ${a.distance_m} m in ${a.duration_s} s`,
        pace !== null && `${paceIn(pace)} per km`,
        heartRate && a.avg_hr !== null && `average heart rate ${a.avg_hr}`,
      ]
        .filter(Boolean)
        .join(", ");
    });
}

/** The text behind "Copy instructions": how plans work here, an example, the safety rules, the race, and the plan from this week on. */
export function aiInstructions(userId: string, today: string, sharing: Sharing = {}, file = dbPath()): string {
  const layers = savedLayers(userId, file);
  const live = layers && flat(layers);
  const heartRate = sharing.heartRate === true;
  const recent = sharing.recentRuns === true ? recentLines(userId, today, heartRate, file) : [];
  const toCome = live && { ...live, zones: heartRate ? live.zones : {}, weeks: live.weeks.filter((w) => addDays(w.start, 6) >= today) };
  const parts = [
    "You are helping a runner write a training plan for an app called Cadent. Ask what they want before you write anything.",
    'When you write the plan, send all of it as one JSON code block in the format "cadent.plan/v1", like the example below. Send the whole plan each time, never only the part that changed.',
    `The format:
- Distances are whole metres, times are seconds, and paces are seconds per km as [fastest, slowest].
- Each week starts on a Monday ("start"), has an "index" one higher than the week before, and "cutback": true if it is a lighter week. Every session's date falls inside its week.
- A session is a run ("kind": "run") or a lift ("kind": "lift", with a "name" such as "Full body", "Upper" or "Legs").
- A run's "type" is one of ${RUN_TYPES.join(", ")}. It always has "distance_m". Add "duration_s" only if the run goes by time.
- A workout's steps go in "blocks". A step has a "label" and either "distance_m" or "duration_s". It can have a target: "pace_s_per_km", "zone" or "hr_ceiling".
- To repeat one step, give it "reps", with "recovery_s" or "recovery_m" for the recovery between them.
- To repeat several steps, use a block with only "label", "reps" and "steps". Repeats can't go inside repeats.
- "lap_button": true means the runner ends the step by pressing the lap button. Its length is then an estimate.
- Use the labels warm-up, cool-down, recovery, rest, drills and strides for those steps.${heartRate ? "" : '\n- Leave "zones" as {} and keep heart-rate targets out. Cadent already has them.'}`,
    `The safety rules, which Cadent checks:
- A long run is at most ${Math.round(MAX_RATIO * 100)}% of the longest run in the ${WINDOW_DAYS} days before it.
- No run is under ${MIN_DISTANCE_M} m, except a shakeout.
- Every week has one day with no run and no lift.
- A long run is never the day after a full-body lift.`,
    `Today is ${today}. Days before today can't change, so start with this week.`,
    `An example of the format, not a plan to copy:\n${planFile(EXAMPLE)}`,
    live && `The race: ${live.race.distance_m} m on ${live.race.date}, with a goal time of ${live.race.goal_time_s} seconds.`,
    recent.length > 0 && `Recent runs:\n${recent.join("\n")}`,
    toCome && toCome.weeks.length > 0 && `The plan as it is now:\n${heartRate ? planFile(toCome) : withoutHr(JSON.parse(planFile(toCome)))}`,
  ];
  return parts.filter(Boolean).join("\n\n");
}

/** More than a plan and the chat around it: past this nobody means to paste it. */
export const MAX_PASTE_CHARS = 2 * MAX_PLAN_CHARS;
/** How many times an unclosed "{" is skipped over before giving up on the text. */
const MAX_UNCLOSED = 20;

/** Every {...} in the text that isn't inside another, in order, and where each "{" that's never closed is. */
function objectsIn(source: string): { found: { text: string; end: number }[]; open: number[] } {
  const found: { text: string; end: number }[] = [];
  const open: number[] = [];
  for (let start = source.indexOf("{"); start >= 0 && open.length < MAX_UNCLOSED; ) {
    let depth = 0;
    let quoted = false;
    let end = -1;
    for (let i = start; i < source.length; i++) {
      const c = source[i];
      if (quoted) {
        if (c === "\\") i++;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        end = i + 1;
        break;
      }
    }
    if (end > 0) found.push({ text: source.slice(start, end), end });
    else open.push(start);
    start = source.indexOf("{", end > 0 ? end : start + 1);
  }
  return { found, open };
}

/** Parses JSON as a chat app may have mangled it: curly quotes, odd spaces and trailing commas. Undefined if it still isn't JSON. */
function looseJson(source: string): unknown {
  for (const attempt of [(s: string) => s, (s: string) => s.replace(/[\u201c\u201d]/g, '"').replace(/\u00a0/g, " ").replace(/,(\s*[}\]])/g, "$1")]) {
    try {
      return JSON.parse(attempt(source));
    } catch {
      // Tried again, more loosely, or given up on.
    }
  }
  return undefined;
}

const NOTHING_THERE = "There's no plan in that text. Copy the AI's whole answer, with the block of code in it.";
const CUT_OFF = "The plan in that text is cut off or has a typo. Ask the AI to send the whole plan again.";

/** The plan in a chat answer, whatever is written around it. With several, as in a whole conversation, the last one. */
export function findPlan(source: string): { plan: Plan } | { error: string; errors?: string[] } {
  if (source.length > MAX_PASTE_CHARS) return { error: "That text is too long. Paste only the AI's last answer." };
  const { found, open } = objectsIn(source);
  const plan = found.findLast(({ text }) => /weeks/.test(text));
  // A later answer that breaks off: the plan before it isn't the one they meant.
  const cut = plan && open.find((start) => start >= plan.end);
  if (cut !== undefined && /weeks|cadent\.plan/.test(source.slice(cut))) return { error: CUT_OFF };
  const last = plan?.text;
  if (last === undefined) return { error: /cadent\.plan|["\u201c]weeks["\u201d]/.test(source) ? CUT_OFF : NOTHING_THERE };
  if (last.length > MAX_PLAN_CHARS) return { error: "That plan is too big." };
  const raw = looseJson(last);
  return raw === undefined ? { error: CUT_OFF } : readPlan(raw);
}

/**
 * `plan` with the heart-rate zones and limits the instructions left out put back from the live plan, on the workouts
 * that are otherwise the same. One with zones or limits of its own was written knowing them, so it's left alone.
 */
function withHeartRate(plan: Plan, live: Plan): Plan {
  if (Object.keys(plan.zones).length > 0 || JSON.stringify(plan).includes('"hr_ceiling"')) return plan;
  const contents = (run: Run) => withoutHr({ ...run, date: undefined });
  const known = new Map(allSessions(live).flatMap((s) => (s.kind === "run" ? [[contents(s), s] as const] : [])));
  return {
    ...plan,
    zones: live.zones,
    weeks: plan.weeks.map((week) => ({
      ...week,
      sessions: week.sessions.map((s) => {
        const same = s.kind === "run" ? known.get(contents(s)) : undefined;
        return same ? { ...same, date: s.date } : s;
      }),
    })),
  };
}

/**
 * Turns the plan in pasted text, or a plan file's text, into a draft. Days before today stay as they are. Refused
 * when there's a draft already, unless `replace`; otherwise the errors name the week and day to fix.
 */
export function importDraft(userId: string, source: string, today: string, replace = false, file = dbPath()): Draft | DraftError {
  const found = findPlan(source);
  if ("error" in found) return found;
  if (found.plan.weeks.every((w) => addDays(w.start, 6) < today)) return { error: "Every week in that plan is in the past." };
  const layers = savedLayers(userId, file);
  return createDraft(userId, layers ? withHeartRate(found.plan, flat(layers)) : found.plan, today, replace, file);
}

/** The text behind "Copy fix request", to send back to the AI. */
export function fixRequest({ error, errors = [error] }: { error: string; errors?: string[] }): string {
  return `Cadent couldn't use that plan:\n${errors.map((e) => `- ${e}`).join("\n")}\n\nPlease fix this and send the whole plan again as one JSON code block.`;
}
