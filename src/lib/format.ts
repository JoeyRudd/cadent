// Display formatting. Everything else stays in metres and seconds, and per kilometre.

import type { Block, Extra, Run, RunType } from "./plan";
import type { Week } from "./week";

const RUN_TYPE_LABELS: Record<RunType, string> = {
  easy: "Easy run",
  long: "Long run",
  tempo: "Tempo",
  intervals: "Intervals",
  recovery: "Recovery run",
  shakeout: "Shakeout",
  race: "Race",
};

export function runTypeLabel(type: RunType): string {
  return RUN_TYPE_LABELS[type];
}

/** Blocks around a workout's main set, never what names it. */
const SUPPORT_BLOCKS = new Set(["warm-up", "warmup", "drills", "cool-down", "cooldown", "strides", "recovery", "rest"]);

/** Names that say nothing about a workout, so its type names it better. */
const PLAIN_BLOCKS = new Set(["run", "repeat"]);

/** A workout's main set: its first block that isn't warm-up, drills or cool-down. Undefined for a run without blocks. */
export function mainSet(run: Pick<Run, "blocks">): Block | undefined {
  return run.blocks?.find((b) => !SUPPORT_BLOCKS.has(b.label.toLowerCase()));
}

/** What a run is called: a workout by its main set ("Sub-threshold", "HM pace"), anything else by its type. */
export function runLabel(run: Pick<Run, "type" | "blocks">): string {
  const main = mainSet(run);
  const name = main && blockLabel(main).name;
  return name && !PLAIN_BLOCKS.has(name.toLowerCase()) ? name : runTypeLabel(run.type);
}

/** Distances in kilometres or miles. */
export type Units = "km" | "mi";
/** What a run's headline number is: its time, or its distance. */
export type Measure = "time" | "distance";
export type Prefs = { units: Units; measure: Measure };
/** The plan doc's way: runs by time, km as the backup. */
export const DEFAULT_PREFS: Prefs = { units: "km", measure: "time" };
export const UNITS: readonly Units[] = ["km", "mi"];
export const MEASURES: readonly Measure[] = ["time", "distance"];

/** Metres in one km or mile. */
export const METRES: Record<Units, number> = { km: 1000, mi: 1609.344 };

/** 5000 → "5.0" (km, one decimal). */
export function km(metres: number): string {
  return (metres / 1000).toFixed(1);
}

/** 5000 → "5.0" in km, "3.1" in miles (one decimal). */
export function dist(metres: number, units: Units = "km"): string {
  return (metres / METRES[units]).toFixed(1);
}

/** 340 s/km → "5:40". */
export function pace(secondsPerKm: number): string {
  const seconds = String(secondsPerKm % 60).padStart(2, "0");
  return `${Math.floor(secondsPerKm / 60)}:${seconds}`;
}

/** 340 s/km → "5:40" per km, "9:07" per mile. */
export function paceIn(secondsPerKm: number, units: Units = "km"): string {
  return pace(Math.round((secondsPerKm * METRES[units]) / 1000));
}

/** "/km" or "/mi". */
export function perUnit(units: Units = "km"): string {
  return `/${units}`;
}

/** A run's pace target: 405 → "~6:45 /km", [390, 420] → "6:30–7:00 /km". */
export function paceTarget(target: NonNullable<Run["pace_s_per_km"]>, units: Units = "km"): string {
  if (typeof target === "number") return `~${paceIn(target, units)} ${perUnit(units)}`;
  if (target[0] === target[1]) return paceTarget(target[0], units);
  return `${paceIn(target[0], units)}–${paceIn(target[1], units)} ${perUnit(units)}`;
}

/** A run's time the way the plan writes it: 3900 → "65 min", 6900 → "1:55 h". */
export function runTime(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes < 90 ? `${minutes} min` : `${hoursMinutes(seconds)} h`;
}

/** 5000 → "5.0 km" or "3.1 mi". */
export function distance(m: number, units: Units = "km"): string {
  return `${dist(m, units)} ${units}`;
}

/** A pair of shoes' distance, to the whole km or mile: 412300 → "412 km". */
export function wholeDistance(m: number, units: Units = "km"): string {
  return `${Math.round(m / METRES[units])} ${units}`;
}

/** Many runs' time together: 144600 → "40 h 10 min", 2700 → "45 min". */
export function longTime(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

/** Which of a run's amounts leads, as number and unit: "65" "min" by time (when it has one), "10.0" "km" by distance. */
export function headline(
  amounts: { distance_m: number; duration_s?: number },
  prefs: Prefs = DEFAULT_PREFS,
): { value: string; unit: string } {
  if (prefs.measure === "time" && amounts.duration_s !== undefined) {
    const [value, unit] = runTime(amounts.duration_s).split(" ");
    return { value, unit };
  }
  return { value: dist(amounts.distance_m, prefs.units), unit: prefs.units };
}

/** A run's headline number and unit, and its backup: "65" "min" "about 10.0 km" by time, "10.0" "km" "65 min" by distance. */
export function target(run: Run, prefs: Prefs = DEFAULT_PREFS): { value: string; unit: string; backup?: string } {
  const byTime = prefs.measure === "time" && run.duration_s !== undefined;
  const backup = byTime ? `about ${distance(run.distance_m, prefs.units)}` : run.duration_s !== undefined ? runTime(run.duration_s) : undefined;
  return { ...headline(run, prefs), backup };
}

/** A run's target on one line: "65 min" or "10.0 km". */
export function targetText(run: Run, prefs: Prefs = DEFAULT_PREFS): string {
  const { value, unit } = target(run, prefs);
  return `${value} ${unit}`;
}

/** { strides, reps [4, 6], 20 s } → "Strides 4–6 × 20 s"; without reps → "20 s strides". */
export function extraLabel(extra: Extra): string {
  if (!extra.reps) return `${duration(extra.duration_s)} ${extra.type}`;
  const reps = typeof extra.reps === "number" ? extra.reps : `${extra.reps[0]}–${extra.reps[1]}`;
  return `${extra.type.charAt(0).toUpperCase()}${extra.type.slice(1)} ${reps} × ${duration(extra.duration_s)}`;
}

/** 20 → "20 s", 300 → "5 min", 90 → "1 min 30 s". */
export function duration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = `${Math.floor(seconds / 60)} min`;
  return seconds % 60 === 0 ? minutes : `${minutes} ${seconds % 60} s`;
}

/** 26400 s → "7:20" (hours and minutes, for sleep and weekly time). */
export function hoursMinutes(seconds: number): string {
  return pace(Math.round(seconds / 60));
}

/** Epoch seconds → "2:40 AM" in the user's time zone. */
export function timeOfDay(t_s: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(new Date(t_s * 1000));
}

/** 2480 → "41:20", 3725 → "1:02:05" (a run's time). */
export function clock(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const rest = pace(seconds % 3600);
  return hours > 0 ? `${hours}:${rest.padStart(5, "0")}` : rest;
}

/** "z2" → "Zone 2". */
export function zoneLabel(zone: string): string {
  return `Zone ${zone.replace(/^z/, "")}`;
}

// Plan dates parse as UTC midnight, so format them in UTC to keep the same calendar day.

/** "2026-10-27" → "Tuesday, Oct 27". */
export function dayLabel(day: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(day));
}

/** "2026-10-27" → "Tue, Oct 27". */
export function shortDayLabel(day: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(day));
}

/** "2026-10-28" → "Wed". */
export function weekday(day: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(day));
}

/** One workout block as a name and a detail line, e.g. "Sub-threshold" / "4 × 6 min @ 5:40–5:55 /km, 1 min rest". */
export function blockLabel(block: Block, units: Units = "km"): { name: string; detail: string } {
  if (block.steps) return repeatLabel(block, block.steps, units);
  let amount = "";
  if (block.distance_m !== undefined) amount = distance(block.distance_m, units);
  else if (block.duration_s !== undefined) amount = duration(block.duration_s);

  const parts: string[] = [];
  if (block.reps) parts.push(amount ? `${block.reps} × ${amount}` : `× ${block.reps}`);
  else if (amount) parts.push(amount);
  if (block.pace_s_per_km) parts.push(`@ ${paceTarget(block.pace_s_per_km, units)}`);
  if (block.hr_ceiling) parts.push(`under ${block.hr_ceiling} bpm`);

  let detail = parts.join(" ");
  detail += recoveryNote(block, units);
  if (block.lap_button) detail += ", until you press lap";
  return { name: block.label.charAt(0).toUpperCase() + block.label.slice(1), detail };
}

function recoveryNote({ recovery_s, recovery_m }: Block, units: Units): string {
  if (recovery_s) return `, ${duration(recovery_s)} rest`;
  return recovery_m ? `, ${distance(recovery_m, units)} recovery` : "";
}

/** A repeat of several steps: "Hills" / "4 × (hard 3 min, float 1 min)". One just called "repeat" goes by its first step. */
function repeatLabel(block: Block, steps: Block[], units: Units): { name: string; detail: string } {
  const labels = steps.map((step) => blockLabel(step, units));
  const own = block.label.charAt(0).toUpperCase() + block.label.slice(1);
  return {
    name: PLAIN_BLOCKS.has(block.label.toLowerCase()) ? labels[0].name : own,
    detail: `${block.reps} × (${labels.map((l) => `${l.name.toLowerCase()} ${l.detail}`.trim()).join(", ")})${recoveryNote(block, units)}`,
  };
}

const SHORT_DATE = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** "2026-10-26" → "Oct 26". */
export function shortDate(day: string): string {
  return SHORT_DATE.format(new Date(day));
}

/** A run's time and pace on one line: "41:12 · 5:48 /km". */
export function timeAndPace(duration_s: number, pace_s_per_km: number | null, units: Units = "km"): string {
  return pace_s_per_km === null ? clock(duration_s) : `${clock(duration_s)} · ${paceIn(pace_s_per_km, units)} ${perUnit(units)}`;
}

/** "2026-10-28" → "28". */
export function dayOfMonth(day: string): string {
  return String(Number(day.slice(8, 10)));
}

type WeekAmounts = Pick<Week, "planned_m" | "actual_m" | "planned_s" | "duration_s">;

/** A week's done and planned amounts by prefs: running time, or distance. */
function amounts(week: WeekAmounts, prefs: Prefs): { done: number; planned: number; byTime: boolean } {
  const byTime = prefs.measure === "time";
  return byTime
    ? { done: week.duration_s, planned: week.planned_s, byTime }
    : { done: week.actual_m, planned: week.planned_m, byTime };
}

/** The week's done and planned as shown, their unit, and how far along it is: "3:10" of "5:10" h, or "32.0" of "48.0" km. */
export function weekTotals(
  week: WeekAmounts,
  prefs: Prefs = DEFAULT_PREFS,
): { done: string; planned: string; unit: string; percent: number } {
  const { done, planned, byTime } = amounts(week, prefs);
  const show = (n: number) => (byTime ? hoursMinutes(n) : dist(n, prefs.units));
  return {
    done: show(done),
    planned: show(planned),
    unit: byTime ? "h" : prefs.units,
    percent: planned > 0 ? Math.min(100, (done / planned) * 100) : 0,
  };
}

/** Where a week stands against the plan, in a few gentle words, by time or by distance. */
export function weekProgress(
  week: Pick<Week, "start" | "end"> & WeekAmounts,
  today: string,
  prefs: Prefs = DEFAULT_PREFS,
): string {
  if (week.start > today) return `Starts ${shortDayLabel(week.start)}`;
  const { done, planned, byTime } = amounts(week, prefs);
  const toGo = planned - done;
  const amount = byTime ? hoursMinutes(Math.max(toGo, 0)) : distance(toGo, prefs.units);
  if (toGo <= 0) return byTime ? "Week's time done" : "Week's distance done";
  if (week.end < today) return `${amount} under plan, that's fine`;
  return `${amount} to go`;
}

/** How far a week is from this one: "This week", "Last week", "3 weeks ago", "Next week", "In 3 weeks". Both are Mondays. */
export function weeksAway(start: string, thisWeek: string): string {
  const weeks = Math.round((new Date(start).getTime() - new Date(thisWeek).getTime()) / (7 * 24 * 3600 * 1000));
  if (weeks === 0) return "This week";
  if (weeks === -1) return "Last week";
  if (weeks === 1) return "Next week";
  return weeks < 0 ? `${-weeks} weeks ago` : `In ${weeks} weeks`;
}

/** How long ago `then` (an ISO time) was at `now`: "just now", "14 min ago", "3 h ago", "2 days ago". */
export function ago(then: string, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(then).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / (24 * 60))} days ago`;
}

/** "Changed from 16.0 km" for a run whose distance was changed (changes.ts), otherwise undefined. */
export function changedNote(run: Run, units: Units = "km"): string | undefined {
  if (run.planned_distance_m === undefined) return undefined;
  return `Changed from ${distance(run.planned_distance_m, units)}`;
}
