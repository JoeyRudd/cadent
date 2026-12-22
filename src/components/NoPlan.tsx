import Link from "next/link";

import { HeroWords } from "@/components/Hero";
import { PRIMARY_BUTTON } from "@/components/iconButton";
import { Sheet, Top } from "@/components/Page";

// What a page shows until the user has imported a training plan. `title` is the page's own top line.
export function NoPlan({ title }: { title: string }) {
  return (
    <>
      <Top title={title}>
        <HeroWords
          over="Training plan"
          title="No plan yet"
          details={["Import your plan in Settings. Cadent then shows today’s run, your week against the plan, and a safety check."]}
        >
          <Link href="/settings" className={`${PRIMARY_BUTTON} flex items-center justify-center`}>
            Open Settings
          </Link>
        </HeroWords>
      </Top>
      <Sheet />
    </>
  );
}
