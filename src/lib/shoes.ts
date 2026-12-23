// The user's shoes and what's been run in them. Server-only. Nothing is counted up in the database: a pair's
// total is what it started with plus the recorded runs it was worn for, worked out on every read. A run's
// pair is the one picked for it, or else the usual pair for its kind on that day.

import { randomUUID } from "node:crypto";

import { activitiesBetween, dbPath, readTable, writeTable, type Activity } from "./activities";
import { dist, METRES, type Units } from "./format";
import { currentPlan } from "./moves";
import { allSessions, runOn, type Plan } from "./plan";
import { TABLES } from "./scope";
import { SHOE_KINDS, shoeKind, type Shoe, type ShoeKind, type WornShoe } from "./shoekinds";
import { addDays, ESTIMATE_PACE_S_PER_KM, isRun, paceOf } from "./week";

/** A kind's usual pair from a day on, until a later row for that kind. Null: none. */
type Usual = { kind: string; from_date: string; shoe_id: string | null };
/** The pair picked for one run. `planned`: keyed by the day the plan gave it, so it follows a move; otherwise by the day it was run. */
type Pick = { date: string; planned: number; shoe_id: string | null };
export type Shoes = { shoes: Shoe[]; usual: Usual[]; picks: Pick[] };

const SCHEMA = [TABLES.shoes, TABLES.usual_shoes, TABLES.run_shoes].join(";\n");

export function savedShoes(userId: string, file = dbPath()): Shoes {
  return readTable(
    "shoes",
    { shoes: [], usual: [], picks: [] },
    (db) => ({
      shoes: (
        db.prepare("SELECT id, brand, model, start_m, start_s, retired FROM shoes WHERE user_id = ? ORDER BY added_at").all(userId) as (Omit<
          Shoe,
          "retired"
        > & { retired: number })[]
      ).map((s) => ({ ...s, retired: s.retired === 1 })),
      usual: db.prepare("SELECT kind, from_date, shoe_id FROM usual_shoes WHERE user_id = ? ORDER BY from_date").all(userId) as Usual[],
      picks: db.prepare("SELECT date, planned, shoe_id FROM run_shoes WHERE user_id = ?").all(userId) as Pick[],
    }),
    file,
  );
}

/** The pair for the run on `date`, and whether it was picked for that run rather than being the usual one. */
export function shoeFor({ shoes, usual, picks }: Shoes, plan: Plan | undefined, date: string): { shoe?: Shoe; picked: boolean } {
  const run = plan && runOn(plan, date);
  const pick =
    picks.find((p) => p.planned === 0 && p.date === date) ??
    (run && picks.find((p) => p.planned === 1 && p.date === (run.planned_date ?? date)));
  const { kind } = shoeKind(run?.type);
  const id = pick ? pick.shoe_id : usual.findLast((u) => u.kind === kind && u.from_date <= date)?.shoe_id;
  return { shoe: shoes.find((s) => s.id === id), picked: pick !== undefined };
}

/** Each kind's usual pair as last set, which can start from tomorrow (startsOn). */
export function usualShoes({ usual }: Shoes): Record<ShoeKind, string | null> {
  return Object.fromEntries(
    SHOE_KINDS.map(({ kind }) => [kind, usual.findLast((u) => u.kind === kind)?.shoe_id ?? null]),
  ) as Record<ShoeKind, string | null>;
}

/** Every pair with its total, the most used first. */
export function wornShoes(saved: Shoes, plan: Plan | undefined, activities: Activity[]): WornShoe[] {
  const worn = new Map(saved.shoes.map((s) => [s.id, { ...s, distance_m: s.start_m, duration_s: s.start_s, runs: 0 }]));
  for (const activity of activities.filter(isRun)) {
    const shoe = worn.get(shoeFor(saved, plan, activity.date).shoe?.id ?? "");
    if (!shoe) continue;
    shoe.distance_m += activity.distance_m;
    shoe.duration_s += activity.duration_s;
    shoe.runs += 1;
  }
  return [...worn.values()].sort((a, b) => b.distance_m - a.distance_m);
}

/** The user's shoes as saved, with their totals up to `today`. */
export function shoesOf(userId: string, plan: Plan | undefined, today: string, file = dbPath()): Shoes & { worn: WornShoe[] } {
  const saved = savedShoes(userId, file);
  // No pairs, nothing to count: skip reading every run.
  const activities = saved.shoes.length > 0 ? activitiesBetween(userId, "0000-01-01", today, file) : [];
  return { ...saved, worn: wornShoes(saved, plan, activities) };
}

/** The runner's pace over their recorded runs of the last 120 days, for the time already on a pair. */
export function usualPace(userId: string, today: string, file = dbPath()): number {
  const runs = activitiesBetween(userId, addDays(today, -120), today, file).filter(isRun);
  const sum = (of: "distance_m" | "duration_s") => runs.reduce((total, a) => total + a[of], 0);
  return paceOf(sum("distance_m"), sum("duration_s")) ?? ESTIMATE_PACE_S_PER_KM;
}

/** What the shoe form sends, or why it can't be saved. */
type ShoeFields = { brand: string; model: string; start_m: number };

/** More than any pair lasts: past this it's a typo. */
const MOST_M = 10_000_000;

export function parseShoe(form: FormData, units: Units): ShoeFields | { error: string } {
  const text = (name: string) => form.get(name)?.toString().trim() ?? "";
  const [brand, model, start] = [text("brand"), text("model"), text("start")];
  if (!brand || brand.length > 40) return { error: "Pick a brand, or type one." };
  if (!model || model.length > 60) return { error: "Type the model, like Vomero Plus." };
  const start_m = Math.round(Number(start) * METRES[units]);
  if (!(start_m >= 0 && start_m <= MOST_M)) return { error: `Type the distance already on them in ${units}, or leave it empty.` };
  return { brand, model, start_m };
}

const timeAt = (metres: number, pace_s_per_km: number) => Math.round((metres / 1000) * pace_s_per_km);

/** The first day a new usual pair counts: today, or tomorrow once today's run is done, since that was in the old pair. */
function startsOn(userId: string, today: string, file: string): string {
  return activitiesBetween(userId, today, today, file).some(isRun) ? addDays(today, 1) : today;
}

/** Runs `write` against the shoe tables, all or nothing. */
function save(write: Parameters<typeof writeTable<void>>[1], file: string): void {
  writeTable(
    SCHEMA,
    (db) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        write(db);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    file,
  );
}

const SET_USUAL = "INSERT OR REPLACE INTO usual_shoes (user_id, kind, from_date, shoe_id) VALUES (?, ?, ?, ?)";
const SET_RUN = "INSERT OR REPLACE INTO run_shoes (user_id, date, planned, shoe_id) VALUES (?, ?, ?, ?)";

/** Adds a pair, the usual one for `kinds` from the next run on. */
export function addShoe(userId: string, { brand, model, start_m }: ShoeFields, kinds: ShoeKind[], today: string, file = dbPath()): string {
  const id = randomUUID();
  const start_s = timeAt(start_m, usualPace(userId, today, file));
  const from = startsOn(userId, today, file);
  save((db) => {
    db.prepare("INSERT INTO shoes (user_id, id, brand, model, start_m, start_s, retired, added_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)").run(
      userId,
      id,
      brand,
      model,
      start_m,
      start_s,
      new Date().toISOString(),
    );
    for (const kind of kinds) db.prepare(SET_USUAL).run(userId, kind, from, id);
  }, file);
  return id;
}

/** Changes a pair's name or what it started with. A distance that reads the same in `units` is left as it was, with its time. */
export function editShoe(userId: string, id: string, { brand, model, start_m }: ShoeFields, units: Units, today: string, file = dbPath()): void {
  const shoe = savedShoes(userId, file).shoes.find((s) => s.id === id);
  if (!shoe) return;
  const start =
    dist(start_m, units) === dist(shoe.start_m, units) ? shoe : { start_m, start_s: timeAt(start_m, usualPace(userId, today, file)) };
  save((db) => {
    db.prepare("UPDATE shoes SET brand = ?, model = ?, start_m = ?, start_s = ? WHERE user_id = ? AND id = ?").run(
      brand,
      model,
      start.start_m,
      start.start_s,
      userId,
      id,
    );
  }, file);
}

/** Retires a pair, or brings it back. A retired one keeps its runs but stops being usual for anything or picked for runs to come. */
export function retireShoe(userId: string, id: string, retired: boolean, today: string, file = dbPath()): void {
  const usual = usualShoes(savedShoes(userId, file));
  const from = startsOn(userId, today, file);
  // Picks are keyed by planned date, which a run moved or rolled forward is no longer on.
  const plan = currentPlan(userId, today, file);
  const toCome = plan ? allSessions(plan).flatMap((s) => (s.kind === "run" && s.date >= from ? [s.planned_date ?? s.date] : [])) : [];
  save((db) => {
    db.prepare("UPDATE shoes SET retired = ? WHERE user_id = ? AND id = ?").run(retired ? 1 : 0, userId, id);
    if (!retired) return;
    for (const { kind } of SHOE_KINDS) if (usual[kind] === id) db.prepare(SET_USUAL).run(userId, kind, from, null);
    for (const date of toCome) db.prepare("DELETE FROM run_shoes WHERE user_id = ? AND shoe_id = ? AND planned = 1 AND date = ?").run(userId, id, date);
  }, file);
}

/** Deletes a pair added by mistake: only one with no runs in it. */
export function deleteShoe(userId: string, id: string, today: string, file = dbPath()): void {
  const shoe = shoesOf(userId, currentPlan(userId, today, file), today, file).worn.find((s) => s.id === id);
  if (!shoe || shoe.runs > 0) return;
  save((db) => {
    db.prepare("DELETE FROM shoes WHERE user_id = ? AND id = ?").run(userId, id);
    db.prepare("DELETE FROM usual_shoes WHERE user_id = ? AND shoe_id = ?").run(userId, id);
    db.prepare("DELETE FROM run_shoes WHERE user_id = ? AND shoe_id = ?").run(userId, id);
  }, file);
}

/** Whether `id` is a pair the user can wear: theirs, and not retired. */
const wearable = (userId: string, id: string, file: string) => savedShoes(userId, file).shoes.some((s) => s.id === id && !s.retired);

/** Makes a pair (or null, none) the usual one for a kind of run, from the next run on. Runs already done keep theirs. */
export function setUsualShoe(userId: string, kind: ShoeKind, id: string | null, today: string, file = dbPath()): void {
  if (id !== null && !wearable(userId, id, file)) return;
  const from = startsOn(userId, today, file);
  save((db) => void db.prepare(SET_USUAL).run(userId, kind, from, id), file);
}

/** Picks the pair (or null, none) for the run on `date` alone, before or after it's run. False when there's no such run or pair. */
export function pickShoe(userId: string, date: string, id: string | null, today: string, file = dbPath()): boolean {
  if (id !== null && !wearable(userId, id, file)) return false;
  const plan = currentPlan(userId, today, file);
  const run = plan && runOn(plan, date);
  const done = activitiesBetween(userId, date, date, file).some(isRun);
  if (!run && !done) return false;
  save((db) => void db.prepare(SET_RUN).run(userId, done ? date : (run!.planned_date ?? date), done ? 0 : 1, id), file);
  return true;
}

/**
 * Writes down the pair of every run done so far. Called before the plan is replaced: a run's kind comes from
 * the plan, so without this a new one could move old runs to another pair.
 */
export function settleShoes(userId: string, today: string, file = dbPath()): void {
  const saved = savedShoes(userId, file);
  if (saved.shoes.length === 0) return;
  const plan = currentPlan(userId, today, file);
  const days = new Set(activitiesBetween(userId, "0000-01-01", today, file).filter(isRun).map((a) => a.date));
  save((db) => {
    for (const day of days) db.prepare(SET_RUN).run(userId, day, 0, shoeFor(saved, plan, day).shoe?.id ?? null);
  }, file);
}
