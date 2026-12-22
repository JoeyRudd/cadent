"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { tryChange, type ChangeResult } from "@/lib/changes";
import { parseCheckIn, saveCheckIn, type CheckInState } from "@/lib/checkins";
import { tryDeleteRun } from "@/lib/editdays";
import { tryMove, type MoveResult } from "@/lib/moves";
import { localDate } from "@/lib/plan";
import { verifySession } from "@/lib/session";
import { mondayOf } from "@/lib/week";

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

/** What saving the edit sheet did: why it couldn't, or the safety rules' notes, and the run's new day once it's on another. */
export type SaveResult = { error: string } | { warnings: string[]; movedTo?: string };

/**
 * Saves the edit sheet for the run planned on `planned`, now on `day`: its length from the form's `distance_m`
 * (or with `reset` the plan's own), then its day from `to`. Either can be left out. The safety rules can refuse
 * the length (changes.ts), and then the run doesn't move either. With nothing to say about it, a moved run
 * opens on its new day.
 */
export async function saveRunFor(day: string, planned: string, _prev: SaveResult | undefined, form: FormData): Promise<SaveResult> {
  const user = await verifySession();
  const warnings: string[] = [];
  const to = form.get("to")?.toString();

  if (form.has("distance_m") || form.has("reset")) {
    const distance_m = form.has("reset") ? undefined : Number(form.get("distance_m"));
    let result: ChangeResult;
    try {
      result = tryChange(user.id, planned, distance_m, localDate(new Date(), user.timeZone), day);
    } catch (error) {
      console.error("Couldn't change run", error);
      return { error: "Couldn't save. Try again in a moment." };
    }
    if ("error" in result) return result;
    warnings.push(...result.warnings);
  }

  if (to === undefined) {
    // Outside the try: a saved change must never report a failure.
    refresh();
    return { warnings };
  }

  let result: MoveResult;
  try {
    result = tryMove(user.id, day, to);
  } catch (error) {
    console.error("Couldn't move run", error);
    result = { error: "Couldn't move the run. Try again in a moment." };
  }
  if ("error" in result) {
    // The length, saved above, stands: the page behind the sheet should show it.
    refresh();
    return result;
  }
  // The rest-day notes were on the sheet before saving; the length's weren't, so they're shown before leaving.
  if (warnings.length === 0) redirect(`/run/${to}`);
  return { warnings, movedTo: to };
}

/** Deletes the run now on `date` and opens its week. The sheet showed the safety rules' notes before asking. */
export async function deleteRunFor(date: string): Promise<{ error: string }> {
  const user = await verifySession();
  let result: ChangeResult;
  try {
    result = tryDeleteRun(user.id, date, localDate(new Date(), user.timeZone));
  } catch (error) {
    console.error("Couldn't delete run", error);
    return { error: "Couldn't delete the run. Try again in a moment." };
  }
  if ("error" in result) return result;
  redirect(`/week?start=${mondayOf(date)}`);
}
