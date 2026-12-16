import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { AuthForm } from "@/components/AuthForm";
import { canSignUp } from "@/lib/auth";
import { currentUser } from "@/lib/session";

import { signUp } from "../login/actions";

export const metadata: Metadata = { title: "Create account · Cadent" };

export default function Signup({ searchParams }: PageProps<"/signup">) {
  return (
    <main className="mx-auto max-w-md px-5 py-7">
      <Suspense fallback={<div aria-hidden="true" className="h-96 rounded-card bg-surface" />}>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Reads the session cookie and the database, so it renders per request instead of at build time.
async function Form({ searchParams }: Pick<PageProps<"/signup">, "searchParams">) {
  await connection();
  if (await currentUser()) redirect("/");
  if (!(await canSignUp())) {
    return (
      <section className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4.5">
        <h1 className="text-xl font-semibold">Sign-ups are closed</h1>
        <p className="text-sm text-muted">Ask whoever runs this Cadent to open them, or sign in if you already have an account.</p>
        <Link href="/login" className="text-sm font-semibold text-accent">
          Sign in instead
        </Link>
      </section>
    );
  }
  const { next } = await searchParams;
  return <AuthForm mode="signup" action={signUp} next={typeof next === "string" ? next : undefined} />;
}
