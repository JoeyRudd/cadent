"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import type { SaveResult } from "@/app/run/[date]/actions";
import { aiInstructions, exportPlan, fixRequest, importDraft, type Sharing } from "@/lib/aiplan";
import { applyDraft, createDraft, getDraft, goBack, livePlanId, previousPlan, type Draft, type DraftError } from "@/lib/drafts";
import type { RunEdit } from "@/lib/editworkout";
import type { MoveResult } from "@/lib/moves";
import { buildPlan, type NewPlan } from "@/lib/newplan";
import { localDate } from "@/lib/plan";
import { checkEdits, dropDraft, editDraft, undoDraft, type PlanEdit } from "@/lib/planedit";
import { getPlan } from "@/lib/plans";
import { verifySession } from "@/lib/session";
import { mondayOf } from "@/lib/week";

const NOT_SAVED = { error: "Couldn't save. Try again in a moment." };

/** Runs `change` with the user and their today, then refreshes the pages: after a refusal too, as the draft may have changed on another phone. */
async function onDraft<T extends object>(change: (userId: string, today: string) => T | { error: string } | undefined): Promise<T | { error: string } | undefined> {
  const user = await verifySession();
  let result;
  try {
    result = change(user.id, localDate(new Date(), user.timeZone));
  } catch (error) {
    console.error("Couldn't change the draft", error);
    return NOT_SAVED;
  }
  refresh();
  return result;
}

/** Makes `edits` to the draft `version` names, or to a new one. The edits come from the browser: planedit.ts checks them. */
async function save(version: string | undefined, ...edits: PlanEdit[]): Promise<{ error: string } | { warnings: string[] }> {
  const result = await onDraft((userId, today) => editDraft(userId, version, edits, today));
  // The page shows the rules' notes on the draft itself.
  return result && "error" in result ? { error: result.error } : { warnings: [] };
}

/** One edit from a button or form: a whole week's, or the plan's details. */
export async function editPlanWith(version: string | undefined, edit: PlanEdit): Promise<{ error: string } | { warnings: string[] }> {
  return save(version, edit);
}

export async function moveInDraft(version: string | undefined, from: string, to: string): Promise<MoveResult> {
  return save(version, { kind: "move", from, to });
}

export async function deleteInDraft(version: string | undefined, date: string): Promise<{ error: string } | { warnings: string[] }> {
  return save(version, { kind: "run", date, workout: null });
}

/** Sets the form's `date` to the lift in its `name`, or to none. */
export async function setLiftInDraft(version: string | undefined, _prev: unknown, form: FormData): Promise<{ error: string } | { warnings: string[] }> {
  return save(version, { kind: "lift", date: String(form.get("date")), name: String(form.get("name")) });
}

const runEdits = (date: string, { workout, scope, to }: RunEdit): PlanEdit[] => [
  ...(workout === undefined ? [] : [{ kind: "run" as const, date, workout, later: scope === "later" }]),
  ...(to === undefined ? [] : [{ kind: "move" as const, from: date, to }]),
];

/** Saves the run editor's changes to the draft: the workout, its day, or both. */
export async function saveRunInDraft(version: string | undefined, date: string, edit: RunEdit): Promise<SaveResult> {
  const result = await save(version, ...runEdits(date, edit));
  return "error" in result ? result : { day: edit.to ?? date, ...result };
}

/** Adds the run editor's new run to the draft. */
export async function addRunInDraft(version: string | undefined, date: string, workout: unknown): Promise<SaveResult> {
  return saveRunInDraft(version, date, { workout, scope: "one" });
}

/** What the run editor's workout would do to the draft, for its notes as you go. Saves nothing. */
export async function checkRunInDraft(date: string, workout: unknown, scope: RunEdit["scope"]): Promise<{ error: string } | { warnings: string[] }> {
  const user = await verifySession();
  try {
    return checkEdits(user.id, runEdits(date, { workout, scope }), date, localDate(new Date(), user.timeZone));
  } catch (error) {
    console.error("Couldn't check the draft", error);
    // Only the preview: saving checks again.
    return { warnings: [] };
  }
}

/** Deletes the draft's run on `date` from its editor, and goes back to the week. */
export async function deleteRunFromDraft(version: string | undefined, date: string, query: string): Promise<{ error: string }> {
  const result = await deleteInDraft(version, date);
  if ("error" in result) return result;
  redirect(`/plan/${mondayOf(date)}${query === "?from=settings" ? query : ""}`);
}

export async function undoInDraft(version: string): Promise<{ error: string } | undefined> {
  const result = await onDraft((userId, today) => undoDraft(userId, version, today));
  return result && "error" in result ? { error: result.error } : undefined;
}

/** Throws the draft away, if it's still the one they were looking at. */
export async function discard(version: string): Promise<{ error: string } | undefined> {
  const result = await onDraft((userId, today) => dropDraft(userId, version, today));
  return result && { error: result.error };
}

/** Makes the draft the user's plan, if it's still the one they were looking at and breaks no safety rule. `applied` is for goBackToPlan, and left out for a first plan. */
export async function applyPlan(version: string): Promise<{ error: string } | { warnings: string[]; applied?: string }> {
  const result = await onDraft((userId, today) => {
    const done = applyDraft(userId, version, today);
    return "error" in done ? { error: done.error } : { warnings: [], applied: previousPlan(userId) && livePlanId(userId, today) };
  });
  return result ?? NOT_SAVED;
}

/** Goes back to the plan before the one applyPlan named `applied`, if nothing has changed that one since. */
export async function goBackToPlan(applied: string): Promise<{ error: string } | { warnings: string[] }> {
  const result = await onDraft((userId, today) =>
    livePlanId(userId, today) === applied ? goBack(userId, today) : { error: "Your plan has changed since, so that can't be undone here." },
  );
  if (!result || "error" in result) return result ?? NOT_SAVED;
  return { warnings: result.warnings.map((f) => f.message) };
}

/** Starts a draft with `make`, in place of the one `version` names, and opens it. */
async function startWith(version: string | undefined, make: (userId: string, today: string) => Draft | DraftError | { error: string }): Promise<{ error: string; errors?: string[] }> {
  const result = await onDraft((userId, today): Draft | DraftError | { error: string } =>
    getDraft(userId, today)?.version === version ? make(userId, today) : { error: "Your draft changed in the meantime. Take another look first." },
  );
  if (!result || "error" in result) return result ?? NOT_SAVED;
  redirect("/plan?from=settings");
}

/** Starts a draft from the runner's race and typical week. It comes from the browser: newplan.ts and the draft check it. */
export async function startPlan(version: string | undefined, made: NewPlan): Promise<{ error: string }> {
  return startWith(version, (userId, today) => {
    const built = buildPlan(made, getPlan(userId)?.zones ?? {}, today);
    return "error" in built ? built : createDraft(userId, built.plan, today, true);
  });
}

/** Starts a draft from the plan in `source`: an AI's answer or a plan file. `fix` is what to send back to the AI. */
export async function importDraftFrom(version: string | undefined, source: string): Promise<{ error: string; errors?: string[]; fix?: string }> {
  let fix: string | undefined;
  const { error, errors } = await startWith(version, (userId, today) => {
    const made = importDraft(userId, String(source), today, true);
    if ("error" in made) fix = fixRequest(made);
    return made;
  });
  return { error, errors, fix };
}

/** The text to start a chat with any AI with. Only what `sharing` turns on goes beyond the plan and the race. */
export async function instructionsFor(sharing: Sharing): Promise<string> {
  const user = await verifySession();
  return aiInstructions(user.id, localDate(new Date(), user.timeZone), sharing);
}

/** The user's plan as a plan file's text, for a backup. */
export async function planText(): Promise<string> {
  const user = await verifySession();
  return exportPlan(user.id) ?? "";
}
