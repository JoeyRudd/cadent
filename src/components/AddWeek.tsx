"use client";

import { useState, useTransition } from "react";

import { TEXT_BUTTON } from "@/components/iconButton";
import { SavedNotes } from "@/components/SafetyNote";

/** "+ Add a week", an empty one at the end of the plan. */
export function AddWeek({ action }: { action: () => Promise<{ error: string } | { warnings: string[] }> }) {
  const [result, setResult] = useState<{ error: string } | { warnings: string[] }>();
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" disabled={pending} onClick={() => start(async () => setResult(await action()))} className={`cursor-pointer disabled:opacity-50 ${TEXT_BUTTON}`}>
        + Add a week
      </button>
      <SavedNotes result={result} />
    </>
  );
}
