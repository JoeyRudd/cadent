import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { AuthForm } from "@/components/AuthForm";
import { currentUser } from "@/lib/session";

import { signIn } from "./actions";

export const metadata: Metadata = { title: "Sign in · Cadent" };

export default function Login({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto max-w-md px-5 py-7">
      <Suspense fallback={<div aria-hidden="true" className="h-80 rounded-card bg-surface" />}>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Reads the session cookie, so it renders per request instead of at build time.
async function Form({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  await connection();
  if (await currentUser()) redirect("/");
  const { next } = await searchParams;
  return <AuthForm mode="signin" action={signIn} next={typeof next === "string" ? next : undefined} />;
}
