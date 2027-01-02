"use client";

import { useActionState, useRef, useState } from "react";

import { importPlanFrom, type PlanState } from "@/app/settings/actions";
import type { SheetHandle } from "@/components/BottomSheet";
import { FIELD, PRIMARY_BUTTON } from "@/components/iconButton";
import { SheetRow } from "@/components/SheetRow";
import { MAX_PLAN_CHARS } from "@/lib/planfile";

// Settings › Training plan: a button to a form to import a plan (cadent.plan/v1 JSON, pasted or loaded from a file).
// `replacing` once the user has one.
export function PlanImport({ replacing }: { replacing: boolean }) {
  const [fileError, setFileError] = useState<string>();
  const sheet = useRef<SheetHandle>(null);
  const [state, action, pending] = useActionState<PlanState, FormData>(async (prev, form) => {
    setFileError(undefined);
    const next = await importPlanFrom(prev, form);
    if (next.saved) sheet.current?.close();
    return next;
  }, {});
  const textarea = useRef<HTMLTextAreaElement>(null);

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
    <div>
      <SheetRow
        ref={sheet}
        label={replacing ? "Replace plan" : "Import a plan"}
        title={replacing ? "Replace plan" : "Import a plan"}
        button
      >
        <form action={action} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm">
            Plan file (JSON)
            <input
              type="file"
              accept="application/json,.json"
              onChange={(event) => load(event.target.files?.[0])}
              className={`${FIELD} w-full cursor-pointer py-2 text-sm text-muted file:mr-3 file:h-8 file:cursor-pointer file:rounded-full file:bg-accent-soft file:px-3.5 file:text-sm file:font-semibold file:text-accent-ink`}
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
              className={`${FIELD} min-h-32 py-3 font-mono`}
            />
          </label>
          {replacing && (
            <p className="text-sm text-muted">Replacing your plan also clears runs you moved and distances Claude changed.</p>
          )}
          <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
            {pending ? "Importing…" : replacing ? "Replace plan" : "Import plan"}
          </button>
        </form>

        {error && (
          <p role="alert" className="text-sm text-off-plan">
            {error}
          </p>
        )}
      </SheetRow>
      {state.saved && !error && (
        <p role="status" className="mt-2 text-center text-sm font-medium text-on-plan">
          Imported
        </p>
      )}
    </div>
  );
}
