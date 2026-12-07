"use client";

import { useActionState, useRef, useState } from "react";

import { importPlanFrom, type PlanState } from "@/app/settings/actions";
import { FIELD, PRIMARY_BUTTON } from "@/components/iconButton";
import { MAX_PLAN_CHARS } from "@/lib/planfile";

// Settings › Plan: the plan in use, and a form to import another (cadent.plan/v1 JSON, pasted or loaded
// from a file). `current` is undefined until the user has a plan.
export function PlanImport({ current }: { current?: { name: string; weeks: number; race: string } }) {
  const [state, action, pending] = useActionState<PlanState, FormData>(importPlanFrom, {});
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [fileError, setFileError] = useState<string>();

  async function load(file: File | undefined) {
    if (!file || !textarea.current) return;
    if (file.size > MAX_PLAN_CHARS) {
      setFileError("That file is too big for a plan.");
      return;
    }
    setFileError(undefined);
    textarea.current.value = await file.text();
  }

  const error = fileError ?? state.error;

  return (
    <section className="mt-4 flex flex-col gap-3.5 rounded-card border border-line bg-surface p-4.5">
      <div>
        <h2 className="font-semibold">Training plan</h2>
        <p className="text-sm text-muted">
          {current
            ? `${current.name}: ${current.weeks} ${current.weeks === 1 ? "week" : "weeks"}, race on ${current.race}.`
            : "No plan yet. Import one to see your runs against it."}
        </p>
      </div>

      <form action={action} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm">
          Plan file (JSON)
          <input
            type="file"
            accept="application/json,.json"
            onChange={(event) => load(event.target.files?.[0])}
            className={`${FIELD} py-2.5`}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          Or paste it here
          {/* React empties a form after its action. A failed import sends the text back, so it's restored (keyed: a fresh field). */}
          <textarea
            key={state.text}
            ref={textarea}
            name="plan"
            rows={5}
            spellCheck={false}
            defaultValue={state.text}
            className={`${FIELD} min-h-32 py-3 font-mono text-sm`}
          />
        </label>
        {current && (
          <p className="text-sm text-muted">Replacing your plan also clears runs you moved and distances Claude changed.</p>
        )}
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
          {pending ? "Importing…" : current ? "Replace plan" : "Import plan"}
        </button>
      </form>

      {state.saved && !error && (
        <p role="status" className="text-sm text-on-plan">
          Imported {state.saved}.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-off-plan">
          {error}
        </p>
      )}
    </section>
  );
}
