import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { AuthForm } from "@/components/AuthForm";
import { HeroWords } from "@/components/Hero";
import { RAISED_BUTTON } from "@/components/iconButton";
import { PAGE, PagePlaceholder, Sheet, Top } from "@/components/Page";
import { accessLogout, throughAccess } from "@/lib/access";
import { currentUser } from "@/lib/session";

import { signIn } from "./actions";

export const metadata: Metadata = { title: "Sign in · Cadent" };

export default function Login({ searchParams }: PageProps<"/login">) {
  return (
    <main className={PAGE}>
      <Suspense fallback={<PagePlaceholder />}>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Reads the session cookie, so it renders per request instead of at build time.
async function Form({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  await connection();
  if (await currentUser()) redirect("/");
  const requestHeaders = await headers();
  if (throughAccess(requestHeaders)) return <SignInAgain href={accessLogout(requestHeaders)} />;
  const { next } = await searchParams;
  return <AuthForm mode="signin" action={signIn} next={typeof next === "string" ? next : undefined} />;
}

// Cloudflare let them through but Cadent couldn't confirm who they are. Never automatic, so it can't loop:
// the button signs out of Access, which then asks for their email afresh.
function SignInAgain({ href }: { href: string }) {
  return (
    <>
      <Top narrow title="Cadent">
        <HeroWords over="Welcome back" title="Sign in again" details={["Cadent couldn’t confirm your sign-in."]}>
          <a href={href} className={RAISED_BUTTON}>
            Sign in again
          </a>
        </HeroWords>
      </Top>
      <Sheet narrow />
    </>
  );
}
