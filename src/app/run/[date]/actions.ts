"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import type { ChangeResult } from "@/lib/changes";
import { parseCheckIn, saveCheckIn, type CheckInState } from "@/lib/checkins";
import { tryAddWorkout, tryDeleteRun } from "@/lib/editdays";
import { checkEditRun, resetRun, trySaveRun, undoEdit, type EditScope, type RunEdit } from "@/lib/editworkout";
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

/** Why an edit couldn't be saved, or the day the run is on now and the safety rules' notes. */
export type SaveResult = { error: string } | { day: string; warnings: string[] };

const NOT_SAVED = { error: "Couldn't save. Try again in a moment." };

/** What saving the workout would do, for the editor's notes as you go. Saves nothing. */
export async function checkEditFor(date: string, workout: unknown, scope: EditScope): Promise<{ error: string } | { warnings: string[] }> {
  const user = await verifySession();
  try {
    const result = checkEditRun(user.id, date, workout, scope, localDate(new Date(), user.timeZone));
    return "error" in result ? result : { warnings: result.warnings };
  } catch (error) {
    console.error("Couldn't check edit", error);
    // Only the preview: saving checks again.
    return { warnings: [] };
  }
}

/** Saves the editor's changes to the run now on `date`: its workout, its day, or both or neither. */
export async function saveEditFor(date: string, edit: RunEdit): Promise<SaveResult> {
  return editRun((userId, today) => trySaveRun(userId, date, edit, today));
}

/** Adds the editor's new run to `date`. */
export async function addRunFor(date: string, workout: unknown): Promise<SaveResult> {
  return editRun((userId, today) => {
    const result = tryAddWorkout(userId, date, workout, today);
    return "error" in result ? result : { day: date, ...result };
  });
}

/** Puts the run now on `date` back to the plan's workout and length. */
export async function resetRunFor(date: string): Promise<SaveResult> {
  return editRun((userId, today) => {
    const result = resetRun(userId, date, today);
    return "error" in result ? result : { day: date, ...result };
  });
}

/** Undoes the last save or reset, and says which day the run is back on. */
export async function undoEditFor(): Promise<SaveResult> {
  return editRun((userId) => {
    const result = undoEdit(userId);
    return "error" in result ? result : { ...result, warnings: [] };
  });
}

/** Runs `edit` with the user and their today, then refreshes the pages if it saved. */
async function editRun(edit: (userId: string, today: string) => SaveResult): Promise<SaveResult> {
  const user = await verifySession();
  let result: SaveResult;
  try {
    result = edit(user.id, localDate(new Date(), user.timeZone));
  } catch (error) {
    console.error("Couldn't edit run", error);
    return NOT_SAVED;
  }
  // Outside the try: a saved edit must never report a failure.
  if ("day" in result) refresh();
  return result;
}

/** Deletes the run now on `date` and opens its week. The editor showed the safety rules' notes before asking. */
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
  // So the phone drops the deleted run's own pages: a new run can be added there.
  refresh();
  redirect(`/week?start=${mondayOf(date)}`);
}
