"use server";

import { refresh } from "next/cache";

import { saveAccount } from "@/lib/auth";
import { connectGarmin, disconnectGarmin, type ConnectState } from "@/lib/garmin";
import { MEASURES, UNITS, type Measure, type Units } from "@/lib/format";
import { isTimeZone } from "@/lib/plan";
import { verifySession } from "@/lib/session";

/** Garmin's sign-in codes are six digits; anything else never reaches the script. */
const CODE = /^\d{6}$/;

/** Connects Garmin from the Settings form: email and password first, then the MFA code if Garmin asks. */
export async function connect(_prev: ConnectState, form: FormData): Promise<ConnectState> {
  const user = await verifySession();
  const code = form.get("code")?.toString().trim();
  const email = form.get("email")?.toString().trim();
  const password = form.get("password")?.toString();
  let state: ConnectState;
  if (code !== undefined) {
    if (!CODE.test(code)) return { step: "mfa", error: "Enter the 6-digit code from Garmin." };
    state = await connectGarmin(user.id, { code });
  } else if (email && password) {
    state = await connectGarmin(user.id, { email, password });
  } else {
    return { error: "Enter your Garmin email and password." };
  }
  if (state.connected) refresh();
  return state;
}

/** Deletes Garmin's saved token. */
export async function disconnect(): Promise<string | undefined> {
  const user = await verifySession();
  const error = await disconnectGarmin(user.id);
  if (!error) refresh();
  return error;
}

/** Saves the time zone the user's days are counted in (a Settings select, so only a real zone arrives). */
export async function saveTimeZone(form: FormData): Promise<void> {
  const user = await verifySession();
  const timeZone = form.get("timeZone");
  if (typeof timeZone !== "string" || !isTimeZone(timeZone)) return;
  await saveAccount(user.id, { timeZone });
  refresh();
}

/** Saves km or miles, or time or distance first: whichever one of the two the form sends. */
export async function savePrefs(form: FormData): Promise<void> {
  const user = await verifySession();
  const units = form.get("units");
  const measure = form.get("measure");
  let changes: { units: Units } | { measure: Measure };
  if (UNITS.includes(units as Units)) changes = { units: units as Units };
  else if (MEASURES.includes(measure as Measure)) changes = { measure: measure as Measure };
  else return;
  await saveAccount(user.id, changes);
  refresh();
}
