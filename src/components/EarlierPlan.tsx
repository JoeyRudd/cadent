"use client";

import { useRef, useState, useTransition } from "react";

import type { SheetHandle } from "@/components/BottomSheet";
import { PRIMARY_BUTTON } from "@/components/iconButton";
import { SavedNotes } from "@/components/SafetyNote";
import { SheetRow } from "@/components/SheetRow";

type Result = { error: string } | { warnings: string[] };

/** Settings › Training plan: goes back to the plan before this one, until it's replaced in turn. */
export function EarlierPlan({ name, goBack }: { name: string; goBack: () => Promise<Result> }) {
  const sheet = useRef<SheetHandle>(null);
  const [result, setResult] = useState<Result>();
  const [pending, start] = useTransition();
  return (
    <>
      <SheetRow ref={sheet} label="Go back to the earlier plan" title="Go back to the earlier plan">
        <p className="text-sm text-muted">Puts back {name} as it was before your last change of plan. Days gone by stay as they are. You can come back to this plan the same way.</p>
        {result && "error" in result && <SavedNotes result={result} />}
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const next = await goBack();
              setResult(next);
              if (!("error" in next)) sheet.current?.close();
            })
          }
          className={`cursor-pointer ${PRIMARY_BUTTON}`}
        >
          {pending ? "Going back…" : "Go back to it"}
        </button>
      </SheetRow>
      {result && !("error" in result) && (
        <div className="px-3">
          <p role="status" className="mb-2 text-sm text-muted">Your earlier plan is back.</p>
          <SavedNotes result={result} />
        </div>
      )}
    </>
  );
}
