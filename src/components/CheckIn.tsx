"use client";

import { startTransition, useActionState, useState } from "react";

import { Segmented } from "@/components/ChoicePicker";
import type { CheckIn as Saved, CheckInState } from "@/lib/checkins";
import { FEELS, feelOf, type Feel } from "@/lib/feel";

const PAIN = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
] as const;

// After a run: how it felt and whether anything hurt, saved as soon as both are answered and again on
// every change. `saved` is the day's earlier check-in, which the form starts from.
export function CheckIn({
  action,
  saved,
}: {
  action: (prev: CheckInState, form: FormData) => Promise<CheckInState>;
  saved?: Saved;
}) {
  const [state, formAction, pending] = useActionState(action, { saved });
  const [feel, setFeel] = useState(saved && feelOf(saved.effort));
  const [pain, setPain] = useState(saved?.pain);
  const isSaved = (f?: Feel, p?: boolean) => state.saved !== undefined && feelOf(state.saved.effort) === f && state.saved.pain === p;
  const unchanged = isSaved(feel, pain);

  // Saves the answers once both are given. An older effort keeps its value until the choice changes.
  function answer(nextFeel = feel, nextPain = pain) {
    setFeel(nextFeel);
    setPain(nextPain);
    if (nextFeel === undefined || nextPain === undefined) return;
    if (isSaved(nextFeel, nextPain)) return;
    const form = new FormData();
    form.set("effort", String(FEELS.find((f) => f.feel === nextFeel)!.effort));
    form.set("pain", String(Number(nextPain)));
    startTransition(() => formAction(form));
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">How did it feel?</h2>
      <Segmented
        legend="How it felt"
        name="feel"
        options={FEELS.map((f) => ({ value: f.feel, label: f.feel }))}
        value={feel}
        onPick={(f) => answer(f)}
      />

      <div className="flex items-center justify-between gap-3">
        <p>Any pain, not soreness?</p>
        <Segmented
          legend="Any pain, not soreness?"
          name="pain"
          options={PAIN}
          value={pain === undefined ? undefined : pain ? "yes" : "no"}
          onPick={(p) => answer(undefined, p === "yes")}
          className="w-36 shrink-0"
        />
      </div>

      {state.error && !pending ? (
        <p role="alert" className="text-sm text-off-plan">
          {state.error}
        </p>
      ) : (
        <p aria-live="polite" className="min-h-5 text-sm text-muted">
          {pending ? "Saving…" : unchanged ? "Saved" : ""}
        </p>
      )}
    </section>
  );
}
