"use server";

import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { clearFailures, destination, recordFailure, tooManyTries } from "@/lib/signin";

export type AuthState = { error?: string };

export async function signIn(_state: AuthState, form: FormData): Promise<AuthState> {
  const email = String(form.get("email") ?? "").trim();
  const requestHeaders = await headers();
  // Best effort: behind a proxy this is the address it reports, which a client can vary on its own.
  const address = requestHeaders.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const keys = [`email:${email.toLowerCase()}`, `address:${address}`];
  if (tooManyTries(keys)) return { error: "Too many tries. Wait a few minutes, then try again." };
  try {
    await (await auth()).api.signInEmail({
      body: { email, password: String(form.get("password") ?? "") },
      headers: requestHeaders,
    });
  } catch (error) {
    if (!(error instanceof APIError)) throw error;
    // 400 and 401 are a wrong or malformed email or password; anything else (a lock, a timeout) isn't the person's fault.
    if (error.statusCode !== 400 && error.statusCode !== 401) return { error: "Couldn't sign in. Try again in a moment." };
    recordFailure(keys);
    return { error: "That email and password don't match." };
  }
  clearFailures(keys);
  redirect(destination(form.get("next")));
}

export async function signUp(_state: AuthState, form: FormData): Promise<AuthState> {
  try {
    await (await auth()).api.signUpEmail({
      body: {
        name: String(form.get("name") ?? "").trim(),
        email: String(form.get("email") ?? "").trim(),
        password: String(form.get("password") ?? ""),
        // The browser's own zone; left out (so the default applies) if it didn't send one.
        timeZone: form.get("timeZone")?.toString() || undefined,
      },
      headers: await headers(),
    });
  } catch (error) {
    // Better Auth's messages here are written for the person ("Password too short", sign-ups closed).
    if (error instanceof APIError) return { error: error.message };
    throw error;
  }
  redirect(destination(form.get("next")));
}

export async function signOut(): Promise<void> {
  await (await auth()).api.signOut({ headers: await headers() });
  redirect("/login");
}
