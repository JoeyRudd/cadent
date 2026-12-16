"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";

import type { AuthState } from "@/app/login/actions";
import { INPUT, PRIMARY_BUTTON } from "@/components/iconButton";

// The sign-in and sign-up card. `next` is where to go afterwards (set by the proxy).
export function AuthForm({
  mode,
  action,
  next,
}: {
  mode: "signin" | "signup";
  action: (state: AuthState, form: FormData) => Promise<AuthState>;
  next?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const signup = mode === "signup";
  const zone = useRef<HTMLInputElement>(null);
  // After hydration: the server can't know the browser's zone, and rendering it would mismatch.
  useEffect(() => {
    if (zone.current) zone.current.value = Intl.DateTimeFormat().resolvedOptions().timeZone;
  }, []);
  const other = `${signup ? "/login" : "/signup"}${next ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <section className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4.5">
      <div>
        <h1 className="text-xl font-semibold">{signup ? "Create your account" : "Sign in to Cadent"}</h1>
        <p className="mt-1 text-sm text-muted">
          {signup ? "Your plan, runs and Garmin connection stay yours." : "Your plan, runs and check-ins."}
        </p>
      </div>

      <form action={formAction} className="flex flex-col gap-3">
        {next && <input type="hidden" name="next" value={next} />}
        {signup && <input ref={zone} type="hidden" name="timeZone" />}
        {signup && (
          <label className="flex flex-col gap-1.5 text-sm">
            Name
            <input name="name" required autoComplete="name" className={INPUT} />
          </label>
        )}
        <label className="flex flex-col gap-1.5 text-sm">
          Email
          <input name="email" type="email" required autoComplete="username" className={INPUT} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          Password
          <input
            name="password"
            type="password"
            required
            minLength={signup ? 8 : undefined}
            autoComplete={signup ? "new-password" : "current-password"}
            className={INPUT}
          />
        </label>
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
          {pending ? (signup ? "Creating…" : "Signing in…") : signup ? "Create account" : "Sign in"}
        </button>
      </form>

      {state.error && (
        <p role="alert" className="text-sm text-off-plan">
          {state.error}
        </p>
      )}

      <p className="text-sm text-muted">
        {signup ? "Have an account? " : "New here? "}
        <Link href={other} className="font-semibold text-accent">
          {signup ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </section>
  );
}
