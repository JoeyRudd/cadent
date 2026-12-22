"use server";

import { refresh } from "next/cache";

import { putBackRun, tryAddRun, tryDeleteRun } from "@/lib/editdays";
import { LIFT_NAMES, liftKind, saveLiftDay } from "@/lib/lifts";
import { savedWarnings, tryMove, type MoveResult } from "@/lib/moves";
import { isDay, localDate, sessionsOn } from "@/lib/plan";
import { getPlan, NO_PLAN } from "@/lib/plans";
import { verifySession, type SessionUser } from "@/lib/session";

/** What editing a day's run or lift did: why it couldn't, or the safety rules' notes as the plan now stands. */
export type DayResult = { error: string } | { warnings: string[] };

/**
 * Sets the form's `date` to the lift kind in the form's `name`, or to no lift when it's empty, then
 * refreshes the page. The day and name come from the client, so they're checked first.
 */
export async function setLiftDay(_prev: DayResult | undefined, form: FormData): Promise<DayResult> {
  const user = await verifySession();
  const date = String(form.get("date"));
  const picked = String(form.get("name"));
  if (!isDay(date) || (picked !== "" && !(LIFT_NAMES as readonly string[]).includes(picked))) {
    return { error: "Pick a day and a kind of lift." };
  }
  try {
    const written = getPlan(user.id);
    if (!written) return { error: NO_PLAN };
    // The plan's own lift that day, so marking the day back to it clears the change. Picking its kind
    // ("Upper" for "Upper (light)") counts as marking it back, so the plan's version comes back.
    const planned = sessionsOn(written, date).find((s) => s.kind === "lift")?.name ?? null;
    const name = picked === "" ? null : planned && liftKind(planned) === picked ? planned : picked;
    saveLiftDay(user.id, date, name, planned);
  } catch (error) {
    console.error("Couldn't save lift day", error);
    return { error: "Couldn't save. Try again in a moment." };
  }
  // Outside the try: a saved lift day must never report a failure.
  refresh();
  return { warnings: savedWarnings(user.id, date) };
}

/** Moves the run now on `from` to `to` (swapping with a run there), from a drag on the Week page, then refreshes it. */
export async function moveRunTo(from: string, to: string): Promise<MoveResult> {
  const user = await verifySession();
  let result: MoveResult;
  try {
    result = tryMove(user.id, from, to);
  } catch (error) {
    console.error("Couldn't move run", error);
    return { error: "Couldn't move the run. Try again in a moment." };
  }
  if ("warnings" in result) refresh();
  return result;
}

/** Adds a run to a day with none, from the Week page's Add run sheet. */
export async function addRun(date: string, type: string, distance_m: number): Promise<DayResult> {
  const user = await verifySession();
  return editDay(user, (today) => tryAddRun(user.id, date, type, distance_m, today));
}

/** Deletes the run now on `date`, from the Week page. */
export async function deleteRun(date: string): Promise<DayResult> {
  const user = await verifySession();
  return editDay(user, (today) => tryDeleteRun(user.id, date, today));
}

/** Puts back the plan's own run deleted from `date`. */
export async function restoreRun(date: string): Promise<DayResult> {
  const user = await verifySession();
  return editDay(user, (today) => putBackRun(user.id, date, today));
}

/** Runs `edit` with the user's today, then refreshes the page if it saved. */
function editDay(user: SessionUser, edit: (today: string) => DayResult): DayResult {
  let result: DayResult;
  try {
    result = edit(localDate(new Date(), user.timeZone));
  } catch (error) {
    console.error("Couldn't edit day", error);
    return { error: "Couldn't save. Try again in a moment." };
  }
  if ("warnings" in result) refresh();
  return result;
}
