import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { HeroWords } from "@/components/Hero";
import { LoadingPlan } from "@/components/Loading";
import { NewPlanForm } from "@/components/NewPlanForm";
import { Page, Sheet, Top } from "@/components/Page";
import { getDraft } from "@/lib/drafts";
import { localDate } from "@/lib/plan";
import { verifySession } from "@/lib/session";

export const metadata: Metadata = { title: "New plan · Cadent" };

export default function NewPlanPage() {
  return (
    <Page>
      <Suspense fallback={<LoadingPlan />}>
        <NewPlan />
      </Suspense>
    </Page>
  );
}

async function NewPlan() {
  await connection();
  const user = await verifySession();
  const today = localDate(new Date(), user.timeZone);
  return (
    <>
      <Top narrow back={{ href: "/settings", label: "Back to Settings" }} title="New plan">
        <HeroWords over="Training plan" title="Build your plan" details={["From your race and the week you run now."]} />
      </Top>
      <Sheet narrow>
        <NewPlanForm units={user.prefs.units} today={today} draft={getDraft(user.id, today)?.version} />
      </Sheet>
    </>
  );
}
