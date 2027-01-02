// A first plan from the runner's own typical week, repeated up to the race. Cadent copies their numbers and checks
// them: it doesn't decide the training. Everything in NewPlan can come from the browser. Server-only.

import { lengthError } from "./changes";
import { isDay, type Plan, type Run } from "./plan";
import { lighter, MAX_WEEKS } from "./planedit";
import { pacesFor } from "./steps";
import { addDays, mondayOf } from "./week";

export type NewPlan = {
  name: string;
  race: Plan["race"];
  /** Each day's run in metres, Monday to Sunday, 0 for none. The longest is the long run. */
  week: number[];
  /** Makes every fourth week lighter. */
  cutbacks: boolean;
};

/** The plan `made` asks for, from today to the race, or what to fix. */
export function buildPlan({ name, race, week, cutbacks }: NewPlan, zones: Plan["zones"], today: string): { plan: Plan } | { error: string } {
  if (typeof race?.date !== "string" || !isDay(race.date) || race.date <= today) return { error: "Pick a race day that's still to come." };
  if (race.date > addDays(today, 7 * MAX_WEEKS)) return { error: "That race is too far off." };
  if (!Array.isArray(week) || week.length !== 7 || week.every((m) => m === 0)) return { error: "Give at least one day a run." };
  const bad = week.filter((m) => m !== 0).map(lengthError).find(Boolean);
  if (bad) return { error: bad };

  const long = week.lastIndexOf(Math.max(...week));
  const plan: Plan = { name, race, zones, weeks: [] };
  const paces = pacesFor(plan);
  for (let start = mondayOf(today), index = 1; start <= race.date; start = addDays(start, 7), index++) {
    const raceWeek = mondayOf(race.date) === start;
    const cutback = cutbacks && index % 4 === 0 && !raceWeek;
    const runs = week
      .map((distance_m, i): Run => ({ date: addDays(start, i), kind: "run", type: i === long ? "long" : "easy", distance_m }))
      // The week before the race keeps its easy runs, up to two days before.
      .filter((r) => r.distance_m > 0 && r.date >= today && r.date < addDays(race.date, r.type === "long" ? -6 : -1))
      .map((r) => (cutback ? lighter(r, paces) : r));
    plan.weeks.push({ index, start, cutback, sessions: raceWeek ? [...runs, { date: race.date, kind: "run", type: "race", distance_m: race.distance_m }] : runs });
  }
  return { plan };
}
