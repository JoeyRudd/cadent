"use server";

import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { throughAccess } from "@/lib/access";
import { auth } from "@/lib/auth";
import { clearTries, destination, forgiveTry, recordTry, tooManyTries } from "@/lib/signin";

export type AuthState = { error?: string };

/** The longest a real address gets; the rest of a longer one isn't kept with its tries (signin.ts). */
const MAX_EMAIL = 254;

export async function signIn(_state: AuthState, form: FormData): Promise<AuthState> {
  const email = String(form.get("email") ?? "").trim();
  const requestHeaders = await headers();
  // Passwords are for Tailscale only: guessing them must not be possible from the internet.
  if (throughAccess(requestHeaders)) redirect("/");
  // The last address is the one our own proxy added; any before it came from the client, which can make them up.
  const address = requestHeaders.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
  const keys = [`email:${email.slice(0, MAX_EMAIL).toLowerCase()}`, `address:${address}`];
  if (tooManyTries(keys)) return { error: "Too many tries. Wait a few minutes, then try again." };
  recordTry(keys);
  try {
    await (await auth()).api.signInEmail({
      body: { email, password: String(form.get("password") ?? "") },
      headers: requestHeaders,
    });
  } catch (error) {
    // 400 and 401 are a wrong or malformed email or password; anything else (a lock, a timeout) isn't the person's fault.
    if (error instanceof APIError && (error.statusCode === 400 || error.statusCode === 401)) {
      return { error: "That email and password don't match." };
    }
    forgiveTry(keys);
    if (!(error instanceof APIError)) throw error;
    return { error: "Couldn't sign in. Try again in a moment." };
  }
  clearTries(keys);
  redirect(destination(form.get("next")));
}

export async function signUp(_state: AuthState, form: FormData): Promise<AuthState> {
  const requestHeaders = await headers();
  if (throughAccess(requestHeaders)) redirect("/");
  try {
    await (await auth()).api.signUpEmail({
      body: {
        name: String(form.get("name") ?? "").trim(),
        email: String(form.get("email") ?? "").trim(),
        password: String(form.get("password") ?? ""),
        // The browser's own zone; left out (so the default applies) if it didn't send one.
        timeZone: form.get("timeZone")?.toString() || undefined,
      },
      headers: requestHeaders,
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
