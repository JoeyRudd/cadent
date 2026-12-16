import Link from "next/link";

import { PRIMARY_BUTTON } from "@/components/iconButton";

// What a page shows until the user has imported a training plan.
export function NoPlan() {
  return (
    <section className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4.5">
      <div>
        <h1 className="text-xl font-semibold">No plan yet</h1>
        <p className="mt-1 text-sm text-muted">
          Import your training plan in Settings. Cadent then shows today&apos;s run, your week against the plan, and a safety check.
        </p>
      </div>
      <Link href="/settings" className={`${PRIMARY_BUTTON} flex items-center justify-center`}>
        Open Settings
      </Link>
    </section>
  );
}
