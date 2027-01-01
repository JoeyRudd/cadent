// Reads a training plan file (schema cadent.plan/v1) into a Plan. A plan comes from whoever signed in,
// so everything is checked and only the fields the app uses are kept. Pure: no database.

import { shortDayLabel } from "./format";
import { isDay, type Block, type Extra, type Plan, type Run, type RunType, type Session } from "./plan";
import { addDays, mondayOf } from "./week";

const PLAN_SCHEMA = "cadent.plan/v1";

/** A plan is a few hundred kilobytes at most; anything bigger is a mistake or an attack. */
export const MAX_PLAN_CHARS = 500_000;

export const RUN_TYPES = ["easy", "long", "tempo", "intervals", "recovery", "shakeout", "race"] as const satisfies readonly RunType[];

const MAX_WEEKS = 200;
const MAX_SESSIONS = 50;
const MAX_ITEMS = 50;
const MAX_STEPS = 20;
const MAX_REPEATS = 100;
/** How many problems one refusal lists: enough to fix in one go, without a page of them. */
const MAX_ERRORS = 10;
const MAX_RUN_M = 250_000;

/** `errors` lists every problem found, when there's more than the one in `error`. */
export type PlanResult = { plan: Plan } | { error: string; errors?: string[] };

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
    throw new PlanError(`${what} should be a positive number${max < Number.MAX_SAFE_INTEGER ? `, up to ${max}` : ""}.`);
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

/** A repeat's own fields: the lengths and targets belong to its steps. */
const STEP_ONLY = ["distance_m", "duration_s", "pace_s_per_km", "hr_ceiling", "zone", "lap_button"] as const;
/** What a step inside a repeat can't have, so repeats are never nested. */
const REPEAT_ONLY = ["reps", "steps", "recovery_s", "recovery_m"] as const;

function readRecovery(o: Obj, w: string): Pick<Block, "recovery_s" | "recovery_m"> {
  if (o.recovery_s !== undefined && o.recovery_m !== undefined) throw new PlanError(`${w} should have recovery_s or recovery_m, not both.`);
  return {
    ...opt("recovery_s", o.recovery_s, (v) => num(v, `${w} recovery_s`, 86_400)),
    ...opt("recovery_m", o.recovery_m, (v) => num(v, `${w} recovery_m`, MAX_RUN_M)),
  };
}

function readRepeat(o: Obj, w: string, where: string): Block {
  const extra = STEP_ONLY.find((key) => o[key] !== undefined);
  if (extra) throw new PlanError(`${w} has steps, so its ${extra} belongs on one of them.`);
  const reps = num(o.reps, `${w} reps`, MAX_REPEATS);
  if (!Number.isInteger(reps)) throw new PlanError(`${w} reps should be a whole number.`);
  const steps = list(o.steps, `${w} steps`, MAX_STEPS);
  if (steps.length === 0) throw new PlanError(`${w} steps should have at least one step.`);
  return {
    label: o.label === undefined ? "repeat" : text(o.label, `${w} label`),
    reps,
    ...readRecovery(o, w),
    steps: steps.map((step) => readBlock(step, where, true)),
  };
}

function readBlock(value: unknown, where: string, inRepeat = false): Block {
  const w = `${where}: ${inRepeat ? "a repeat's step" : "a block"}'s`;
  const o = obj(value, `${where}: a block`);
  if (inRepeat) {
    const nested = REPEAT_ONLY.find((key) => o[key] !== undefined);
    if (nested) throw new PlanError(`${where}: a step inside a repeat can't have ${nested}. Repeats can't be nested.`);
  } else if (o.steps !== undefined) {
    return readRepeat(o, w, where);
  }
  if (o.lap_button !== undefined && typeof o.lap_button !== "boolean") throw new PlanError(`${w} lap_button should be true or false.`);
  if (o.lap_button && o.distance_m === undefined && o.duration_s === undefined) {
    throw new PlanError(`${w} lap_button needs a duration_s or distance_m too, as an estimate.`);
  }
  return {
    label: text(o.label, `${w} label`),
    ...opt("reps", o.reps, (v) => num(v, `${w} reps`, 1000)),
    ...opt("distance_m", o.distance_m, (v) => num(v, `${w} distance_m`, MAX_RUN_M)),
    ...opt("duration_s", o.duration_s, (v) => num(v, `${w} duration_s`, 86_400)),
    ...opt("pace_s_per_km", o.pace_s_per_km, (v) => pair(v, `${w} pace_s_per_km`)),
    ...opt("hr_ceiling", o.hr_ceiling, (v) => num(v, `${w} hr_ceiling`, 300)),
    ...readRecovery(o, w),
    ...opt("zone", o.zone, (v) => text(v, `${w} zone`, 20)),
    ...(o.lap_button === true && { lap_button: true as const }),
  };
}

function readExtra(value: unknown, where: string): Extra {
  const w = `${where}: an extra's`;
  const o = obj(value, `${where}: an extra`);
  return {
    type: text(o.type, `${w} type`, 50),
    duration_s: num(o.duration_s, `${w} duration_s`, 86_400),
    ...opt("reps", o.reps, (v) => (Array.isArray(v) ? pair(v, `${w} reps`) : num(v, `${w} reps`, 1000))),
  };
}

/** A run without its day: what the workout editor sends, and what a plan file says beside the date. */
export type Workout = Pick<Run, "type" | "distance_m" | "duration_s" | "zone" | "pace_s_per_km" | "extras" | "blocks">;

function readWorkoutFields(o: Obj, where: string): Workout {
  if (!RUN_TYPES.includes(o.type as RunType)) throw new PlanError(`${where}: the type should be one of ${RUN_TYPES.join(", ")}.`);
  return {
    type: o.type as RunType,
    distance_m: num(o.distance_m, `${where}: distance_m`, MAX_RUN_M),
    ...opt("duration_s", o.duration_s, (v) => num(v, `${where}: duration_s`, 86_400)),
    ...opt("zone", o.zone, (v) => text(v, `${where}: zone`, 20)),
    ...opt("pace_s_per_km", o.pace_s_per_km, (v) =>
      Array.isArray(v) ? pair(v, `${where}: pace_s_per_km`) : num(v, `${where}: pace_s_per_km`, 3600),
    ),
    ...opt("extras", o.extras, (v) => list(v, `${where}: extras`, MAX_ITEMS).map((e) => readExtra(e, where))),
    ...opt("blocks", o.blocks, (v) => list(v, `${where}: blocks`, MAX_ITEMS).map((b) => readBlock(b, where))),
  };
}

/** Checks a workout from the editor field by field, like one in a plan file. One with blocks needs no distance: that's worked out from them (steps.ts). */
export function parseWorkout(value: unknown): { workout: Workout } | { error: string } {
  try {
    const { blocks, distance_m, ...rest } = obj(value, "The run");
    const stepped = Array.isArray(blocks) && blocks.length === 0 ? undefined : blocks;
    return { workout: readWorkoutFields({ ...rest, blocks: stepped, distance_m: stepped === undefined ? distance_m : 1 }, "This run") };
  } catch (error) {
    if (error instanceof PlanError) return { error: error.message };
    throw error;
  }
}

function readSession(value: unknown, nth: number, week: { index: number; start: string; end: string }): Session {
  const o = obj(value, `Week ${week.index}: session ${nth}`);
  const date = day(o.date, `Week ${week.index}: session ${nth}'s date`);
  // The day in words for the runner, and as the file has it for whoever fixes the file.
  const where = `Week ${week.index}, ${shortDayLabel(date)} (${date})`;
  if (date < week.start || date > week.end) throw new PlanError(`${where} is outside week ${week.index} (${week.start} to ${week.end}).`);

  if (o.kind === "lift") {
    return {
      date,
      kind: "lift",
      name: text(o.name, `${where}: the lift's name`),
      ...opt("after_run", o.after_run, (v) => {
        if (typeof v !== "boolean") throw new PlanError(`${where}: after_run should be true or false.`);
        return v;
      }),
    };
  }
  if (o.kind !== "run") throw new PlanError(`${where}: kind should be "run" or "lift".`);
  return { date, kind: "run", ...readWorkoutFields(o, where) };
}

/** A week, which must start on a Monday, after `previous` (the start of the week before it, or "" for the first). */
function readWeek(value: unknown, previous: string, errors: string[]): Plan["weeks"][number] {
  const w = obj(value, "A week");
  const index = w.index;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0) throw new PlanError("A week's index should be a whole number.");
  const start = day(w.start, `Week ${index}'s start`);
  if (mondayOf(start) !== start) throw new PlanError(`Week ${index} should start on a Monday, not ${start}.`);
  if (start <= previous) throw new PlanError(`Week ${index} should start after the week before it.`);
  if (w.cutback !== undefined && typeof w.cutback !== "boolean") throw new PlanError(`Week ${index}'s cutback should be true or false.`);
  const end = addDays(start, 6);
  const sessions = list(w.sessions, `Week ${index}'s sessions`, MAX_SESSIONS).flatMap((s, n) => {
    try {
      return [readSession(s, n + 1, { index, start, end })];
    } catch (error) {
      // Kept, so every session that needs fixing is named at once.
      if (!(error instanceof PlanError)) throw error;
      errors.push(error.message);
      return [];
    }
  });
  return { index, start, cutback: w.cutback === true, sessions: sessions.sort((a, b) => a.date.localeCompare(b.date)) };
}

function read(raw: unknown, errors: string[]): Plan {
  const o = obj(raw, "The plan");
  if (o.schema !== PLAN_SCHEMA) throw new PlanError(`The file should say "schema": "${PLAN_SCHEMA}".`);

  const race = obj(o.race, "race");
  const zones = obj(o.zones, "zones");
  if (Object.keys(zones).length > 20) throw new PlanError("zones has more than 20 entries.");

  let previous = "";
  const weeks = list(o.weeks, "weeks", MAX_WEEKS).map((value) => {
    const week = readWeek(value, previous, errors);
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

/** `raw`, already out of JSON, as a Plan, or what to fix. */
export function readPlan(raw: unknown): PlanResult {
  const errors: string[] = [];
  let plan: Plan | undefined;
  try {
    plan = read(raw, errors);
  } catch (error) {
    if (!(error instanceof PlanError)) throw error;
    errors.push(error.message);
  }
  if (plan && errors.length === 0) return { plan };
  return { error: errors[0], ...(errors.length > 1 && { errors: errors.slice(0, MAX_ERRORS) }) };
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
  return readPlan(raw);
}

/** `plan` (a Plan, or one from the browser) as its own file would read: checked again, in the format's field order, without what the app adds to a run. */
export function cleanPlan(plan: unknown): PlanResult {
  return readPlan(typeof plan === "object" && plan !== null ? { ...plan, schema: PLAN_SCHEMA } : plan);
}

/** `plan` as a plan file's text, which parsePlan reads back unchanged. */
export function planFile(plan: Plan): string {
  return JSON.stringify({ schema: PLAN_SCHEMA, ...plan });
}
