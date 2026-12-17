"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { tryChange, type ChangeResult } from "@/lib/changes";
import { parseCheckIn, saveCheckIn, type CheckInState } from "@/lib/checkins";
import { tryMove, type MoveResult } from "@/lib/moves";
import { localDate } from "@/lib/plan";
import { verifySession } from "@/lib/session";

/** Saves the run's check-in from the form. The date and fields come from the client, so they're checked first. */
export async function saveCheckInFor(date: string, _prev: CheckInState, form: FormData): Promise<CheckInState> {
  const user = await verifySession();
  const checkIn = parseCheckIn(date, form);
  if (!checkIn) return { error: "Pick how it felt and answer the pain question." };
  try {
    saveCheckIn(user.id, checkIn);
  } catch (error) {
    console.error("Couldn't save check-in", error);
    return { error: "Couldn't save. Try again in a moment." };
  }
  // Outside the try: a saved check-in must never report a failure.
  refresh();
  return { saved: checkIn };
}

/** Moves the run now on `day` to the form's `to` day, then opens it there. Returns an error message instead when it can't. */
export async function moveRunFor(day: string, _prev: string | undefined, form: FormData): Promise<string | undefined> {
  const user = await verifySession();
  const to = String(form.get("to"));
  let result: MoveResult;
  try {
    result = tryMove(user.id, day, to);
  } catch (error) {
    console.error("Couldn't move run", error);
    return "Couldn't move the run. Try again in a moment.";
  }
  if ("error" in result) return result.error;
  redirect(`/run/${to}`);
}

/**
 * Sets the length of the run planned on `planned`, now on `day`, to the form's `distance_m`, or with `reset`
 * puts it back to the plan's. The safety rules can refuse it (changes.ts).
 */
export async function changeRunFor(
  day: string,
  planned: string,
  _prev: ChangeResult | undefined,
  form: FormData,
): Promise<ChangeResult> {
  const user = await verifySession();
  const distance_m = form.get("reset") ? undefined : Number(form.get("distance_m"));
  let result: ChangeResult;
  try {
    result = tryChange(user.id, planned, distance_m, localDate(new Date(), user.timeZone), day);
  } catch (error) {
    console.error("Couldn't change run", error);
    return { error: "Couldn't save. Try again in a moment." };
  }
  // Outside the try: a saved change must never report a failure.
  if ("warnings" in result) refresh();
  return result;
}
