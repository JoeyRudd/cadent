"use server";

import { refresh } from "next/cache";

import { localDate } from "@/lib/plan";
import { type SessionUser, verifySession } from "@/lib/session";
import { SHOE_KINDS, type ShoeKind } from "@/lib/shoekinds";
import { addShoe, deleteShoe, editShoe, parseShoe, pickShoe, retireShoe, setUsualShoe } from "@/lib/shoes";

/** Why a save failed; nothing when it worked. */
type Failed = { error: string } | undefined;

const isKind = (value: unknown): value is ShoeKind => SHOE_KINDS.some((k) => k.kind === value);

/** Runs `write` for the signed-in user and shows the result. */
async function save(write: (user: SessionUser, today: string) => Failed | void): Promise<Failed> {
  const user = await verifySession();
  try {
    const failed = write(user, localDate(new Date(), user.timeZone));
    if (failed) return failed;
  } catch (error) {
    console.error("Couldn't save shoes", error);
    return { error: "Couldn't save. Try again in a moment." };
  }
  // Outside the try: saved shoes must never report a failure.
  refresh();
}

/** Adds the form's pair, the usual one for each `kind` ticked; or with an `id`, changes that pair. */
export async function saveShoe(id: string | undefined, form: FormData): Promise<Failed> {
  return save((user, today) => {
    const shoe = parseShoe(form, user.prefs.units);
    if ("error" in shoe) return shoe;
    if (id === undefined) addShoe(user.id, shoe, form.getAll("kind").filter(isKind), today);
    else editShoe(user.id, id, shoe, user.prefs.units, today);
  });
}

export async function setRetired(id: string, retired: boolean): Promise<Failed> {
  return save((user, today) => retireShoe(user.id, id, retired, today));
}

export async function removeShoe(id: string): Promise<Failed> {
  return save((user, today) => deleteShoe(user.id, id, today));
}

/** Saves a kind of run's usual pair from its row's select; empty is none. */
export async function saveUsualShoe(kind: ShoeKind, form: FormData): Promise<void> {
  await save((user, today) => {
    const id = form.get("shoe");
    if (isKind(kind) && typeof id === "string") setUsualShoe(user.id, kind, id || null, today);
  });
}

/** Picks the pair for the run on `date` alone; null is none. */
export async function saveRunShoe(date: string, id: string | null): Promise<Failed> {
  return save((user, today) => (pickShoe(user.id, date, id, today) ? undefined : { error: "Couldn't change the shoes for this run." }));
}
