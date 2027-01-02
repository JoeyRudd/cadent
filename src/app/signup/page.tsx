import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { AuthForm } from "@/components/AuthForm";
import { HeroWords } from "@/components/Hero";
import { RAISED_BUTTON } from "@/components/iconButton";
import { PAGE, PagePlaceholder, Sheet, Top } from "@/components/Page";
import { throughAccess } from "@/lib/access";
import { canSignUp } from "@/lib/auth";
import { currentUser } from "@/lib/session";

import { signUp } from "../login/actions";

export const metadata: Metadata = { title: "Create account · Cadent" };

export default function Signup({ searchParams }: PageProps<"/signup">) {
  return (
    <main className={PAGE}>
      <Suspense fallback={<PagePlaceholder />}>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Reads the session cookie and the database, so it renders per request instead of at build time.
async function Form({ searchParams }: Pick<PageProps<"/signup">, "searchParams">) {
  await connection();
  if (await currentUser()) redirect("/");
  // Through Cloudflare Access an account is made on the first visit, so there's no form.
  if (throughAccess(await headers())) redirect("/login");
  if (!(await canSignUp())) {
    return (
      <>
        <Top narrow title="Cadent">
          <HeroWords
            over="Create account"
            title="Sign-ups are closed"
            details={["Ask whoever runs this Cadent to open them, or sign in if you already have an account."]}
          >
            <Link href="/login" className={RAISED_BUTTON}>
              Sign in instead
            </Link>
          </HeroWords>
        </Top>
        <Sheet narrow />
      </>
    );
  }
  const { next } = await searchParams;
  return <AuthForm mode="signup" action={signUp} next={typeof next === "string" ? next : undefined} />;
}
