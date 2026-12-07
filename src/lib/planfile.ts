// Reads a training plan file (schema cadent.plan/v1) into a Plan. A plan comes from whoever signed in,
// so everything is checked and only the fields the app uses are kept. Pure: no database.

import { isDay, type Block, type Extra, type Plan, type RunType, type Session } from "./plan";
import { addDays, mondayOf } from "./week";

const PLAN_SCHEMA = "cadent.plan/v1";

/** A plan is a few hundred kilobytes at most; anything bigger is a mistake or an attack. */
export const MAX_PLAN_CHARS = 500_000;

const RUN_TYPES = ["easy", "long", "tempo", "intervals", "recovery", "shakeout", "race"] as const satisfies readonly RunType[];

const MAX_WEEKS = 200;
const MAX_SESSIONS = 50;
const MAX_ITEMS = 50;
const MAX_RUN_M = 250_000;

export type PlanResult = { plan: Plan } | { error: string };

/** A problem in the file, worded for the person who has to fix it. */
class PlanError extends Error {}

type Obj = Record<string, unknown>;

function obj(value: unknown, what: string): Obj {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new PlanError(`${what} should be an object.`);
  return value as Obj;
}

function list(value: unknown, what: string, max: number): unknown[] {
  if (!Array.isArray(value)) throw new PlanError(`${what} should be a list.`);
  if (value.length > max) throw new PlanError(`${what} has more than ${max} entries.`);
  return value;
}

function text(value: unknown, what: string, max = 100): string {
  if (typeof value !== "string" || value.trim() === "" || value.length > max) {
    throw new PlanError(`${what} should be text, up to ${max} characters.`);
  }
  return value;
}

function num(value: unknown, what: string, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > max) {
    throw new PlanError(`${what} should be a positive number.`);
  }
  return value;
}

function day(value: unknown, what: string): string {
  if (typeof value !== "string" || !isDay(value)) throw new PlanError(`${what} should be a date as YYYY-MM-DD.`);
  return value;
}

function pair(value: unknown, what: string): [number, number] {
  const items = Array.isArray(value) ? value : [];
  if (items.length !== 2) throw new PlanError(`${what} should be two numbers, like [low, high].`);
  const [low, high] = [num(items[0], what), num(items[1], what)];
  if (low > high) throw new PlanError(`${what} should go from low to high.`);
  return [low, high];
}

/** `{ [key]: read(value) }` when the field is present, otherwise nothing: spread it into the result. */
function opt<K extends string, T>(key: K, value: unknown, read: (value: unknown) => T): { [P in K]?: T } {
  return value === undefined ? {} : ({ [key]: read(value) } as { [P in K]?: T });
}

function readBlock(value: unknown, where: string): Block {
  const w = `${where}'s block`;
  const o = obj(value, w);
  return {
    label: text(o.label, `${w} label`),
    ...opt("reps", o.reps, (v) => num(v, `${w} reps`, 1000)),
    ...opt("distance_m", o.distance_m, (v) => num(v, `${w} distance_m`, MAX_RUN_M)),
    ...opt("duration_s", o.duration_s, (v) => num(v, `${w} duration_s`, 86_400)),
    ...opt("pace_s_per_km", o.pace_s_per_km, (v) => pair(v, `${w} pace_s_per_km`)),
    ...opt("hr_ceiling", o.hr_ceiling, (v) => num(v, `${w} hr_ceiling`, 300)),
    ...opt("recovery_s", o.recovery_s, (v) => num(v, `${w} recovery_s`, 86_400)),
    ...opt("zone", o.zone, (v) => text(v, `${w} zone`, 20)),
  };
}

function readExtra(value: unknown, where: string): Extra {
  const w = `${where}'s extra`;
  const o = obj(value, w);
  return {
    type: text(o.type, `${w} type`, 50),
    duration_s: num(o.duration_s, `${w} duration_s`, 86_400),
    ...opt("reps", o.reps, (v) => (Array.isArray(v) ? pair(v, `${w} reps`) : num(v, `${w} reps`, 1000))),
  };
}

function readSession(value: unknown, week: { index: number; start: string; end: string }): Session {
  const o = obj(value, `A session in week ${week.index}`);
  const date = day(o.date, `A session date in week ${week.index}`);
  if (date < week.start || date > week.end) {
    throw new PlanError(`The session on ${date} is outside week ${week.index} (${week.start} to ${week.end}).`);
  }
  const where = `The session on ${date}`;

  if (o.kind === "lift") {
    return {
      date,
      kind: "lift",
      name: text(o.name, `${where}'s name`),
      ...opt("after_run", o.after_run, (v) => {
        if (typeof v !== "boolean") throw new PlanError(`${where}'s after_run should be true or false.`);
        return v;
      }),
    };
  }
  if (o.kind !== "run") throw new PlanError(`${where} should have kind "run" or "lift".`);
  if (!RUN_TYPES.includes(o.type as RunType)) throw new PlanError(`${where} has a type that isn't one of ${RUN_TYPES.join(", ")}.`);

  return {
    date,
    kind: "run",
    type: o.type as RunType,
    distance_m: num(o.distance_m, `${where}'s distance_m`, MAX_RUN_M),
    ...opt("duration_s", o.duration_s, (v) => num(v, `${where}'s duration_s`, 86_400)),
    ...opt("zone", o.zone, (v) => text(v, `${where}'s zone`, 20)),
    ...opt("pace_s_per_km", o.pace_s_per_km, (v) =>
      Array.isArray(v) ? pair(v, `${where}'s pace`) : num(v, `${where}'s pace`, 3600),
    ),
    ...opt("extras", o.extras, (v) => list(v, `${where}'s extras`, MAX_ITEMS).map((e) => readExtra(e, where))),
    ...opt("blocks", o.blocks, (v) => list(v, `${where}'s blocks`, MAX_ITEMS).map((b) => readBlock(b, where))),
  };
}

/** A week, which must start on a Monday, after `previous` (the start of the week before it, or "" for the first). */
function readWeek(value: unknown, previous: string): Plan["weeks"][number] {
  const w = obj(value, "A week");
  const index = w.index;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0) throw new PlanError("A week's index should be a whole number.");
  const start = day(w.start, `Week ${index}'s start`);
  if (mondayOf(start) !== start) throw new PlanError(`Week ${index} should start on a Monday, not ${start}.`);
  if (start <= previous) throw new PlanError(`Week ${index} should start after the week before it.`);
  if (w.cutback !== undefined && typeof w.cutback !== "boolean") throw new PlanError(`Week ${index}'s cutback should be true or false.`);
  const end = addDays(start, 6);
  const sessions = list(w.sessions, `Week ${index}'s sessions`, MAX_SESSIONS).map((s) => readSession(s, { index, start, end }));
  return { index, start, cutback: w.cutback === true, sessions: sessions.sort((a, b) => a.date.localeCompare(b.date)) };
}

function read(raw: unknown): Plan {
  const o = obj(raw, "The plan");
  if (o.schema !== PLAN_SCHEMA) throw new PlanError(`The file should say "schema": "${PLAN_SCHEMA}".`);

  const race = obj(o.race, "race");
  const zones = obj(o.zones, "zones");
  if (Object.keys(zones).length > 20) throw new PlanError("zones has more than 20 entries.");

  let previous = "";
  const weeks = list(o.weeks, "weeks", MAX_WEEKS).map((value) => {
    const week = readWeek(value, previous);
    previous = week.start;
    return week;
  });
  if (weeks.length === 0) throw new PlanError("The plan has no weeks.");

  return {
    name: text(o.name, "The plan's name"),
    race: {
      date: day(race.date, "The race date"),
      distance_m: num(race.distance_m, "The race distance_m", MAX_RUN_M),
      goal_time_s: num(race.goal_time_s, "The race goal_time_s", 864_000),
    },
    zones: Object.fromEntries(Object.entries(zones).map(([name, range]) => [text(name, "A zone name", 20), pair(range, `Zone ${name}`)])),
    weeks,
  };
}

/** A plan file's text as a Plan, or what to fix. Fields the app doesn't use (settings, phase) are dropped. */
export function parsePlan(source: string): PlanResult {
  if (source.length > MAX_PLAN_CHARS) return { error: "That plan is too big." };
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch {
    return { error: "That isn't valid JSON." };
  }
  try {
    return { plan: read(raw) };
  } catch (error) {
    if (error instanceof PlanError) return { error: error.message };
    throw error;
  }
}
