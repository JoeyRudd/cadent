"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";

import { auth } from "@/lib/auth";
import { connectGarmin, disconnectGarmin, type ConnectState } from "@/lib/garmin";
import { MEASURES, UNITS, type Measure, type Units } from "@/lib/format";
import { isTimeZone, localDate } from "@/lib/plan";
import { importPlan } from "@/lib/plans";
import { verifySession } from "@/lib/session";
import { settleShoes } from "@/lib/shoes";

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

/** What the plan form last did: the name of the plan it saved, or why it couldn't, with the text back so the form can keep it. */
export type PlanState = { saved?: string; error?: string; text?: string };

/** Imports the user's plan from the form's text (a chosen file is loaded into it by the form). It replaces any plan they had. */
export async function importPlanFrom(_prev: PlanState, form: FormData): Promise<PlanState> {
  const user = await verifySession();
  const source = form.get("plan");
  if (typeof source !== "string" || source.trim() === "") return { error: "Paste your plan or choose a file." };
  let result;
  try {
    // First, while the old plan still says what kind of run each one was.
    settleShoes(user.id, localDate(new Date(), user.timeZone));
    result = importPlan(user.id, source);
  } catch (error) {
    console.error("Couldn't save plan", error);
    return { error: "Couldn't save the plan. Try again in a moment.", text: source };
  }
  if ("error" in result) return { error: result.error, text: source };
  // Outside the try: a saved plan must never report a failure.
  refresh();
  return { saved: result.plan.name };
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
  await verifySession();
  const timeZone = form.get("timeZone");
  if (typeof timeZone !== "string" || !isTimeZone(timeZone)) return;
  await (await auth()).api.updateUser({ body: { timeZone }, headers: await headers() });
  refresh();
}

/** Saves km or miles, or time or distance first: whichever one of the two the form sends. */
export async function savePrefs(form: FormData): Promise<void> {
  await verifySession();
  const units = form.get("units");
  const measure = form.get("measure");
  let body: { units: Units } | { measure: Measure };
  if (UNITS.includes(units as Units)) body = { units: units as Units };
  else if (MEASURES.includes(measure as Measure)) body = { measure: measure as Measure };
  else return;
  await (await auth()).api.updateUser({ body, headers: await headers() });
  refresh();
}
