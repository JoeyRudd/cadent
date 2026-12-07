"use server";

import { refresh } from "next/cache";

import { verifySession } from "@/lib/session";
import { syncGarmin } from "@/lib/sync";

/** Pulls the latest runs and wellness from Garmin and re-renders the page; returns an error message on failure. */
export async function syncNow(): Promise<string | undefined> {
  const user = await verifySession();
  const error = await syncGarmin(user.id);
  if (!error) refresh();
  return error;
}
