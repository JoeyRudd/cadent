"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";

import type { SaveResult } from "@/app/run/[date]/actions";
import { TEXT_BUTTON } from "@/components/iconButton";
import { SavedNotes } from "@/components/SafetyNote";
import { keepSaved, lastSaved, onSaved, type Saved } from "@/lib/savedrun";

/** "Run saved" over the foot of the run's page after the editor, with Undo and anything the safety rules said about it. */
export function SavedRun({ date, undo }: { date: string; undo: () => Promise<SaveResult> }) {
  const router = useRouter();
  const saved = useSyncExternalStore(onSaved, lastSaved, () => undefined);
  const [failure, setFailure] = useState<{ error: string; of: Saved }>();
  const [pending, start] = useTransition();
  if (saved?.date !== date) return null;
  // Only for the save that couldn't be undone, not the next one.
  const failed = failure?.of === saved ? failure : undefined;

  function onUndo(of: Saved) {
    start(async () => {
      const result = await undo();
      if ("error" in result) {
        setFailure({ ...result, of });
        return;
      }
      keepSaved(undefined);
      if (result.day !== date) router.replace(`/run/${result.day}${window.location.search}`);
    });
  }

  return (
    <div role="status" className="fixed inset-x-0 bottom-tabbar z-10 mx-auto max-w-md space-y-2 px-4 pb-3">
      <div className="space-y-2 rounded-card bg-dialog p-3 shadow-lg ring-1 ring-line">
        <div className="flex items-center">
          <p className="flex-1 pl-1 font-medium">{saved.message}</p>
          {saved.undo && !failed && (
            <button type="button" disabled={pending} onClick={() => onUndo(saved)} className={`cursor-pointer ${TEXT_BUTTON}`}>
              {pending ? "Undoing…" : "Undo"}
            </button>
          )}
          <button
            type="button"
            onClick={() => keepSaved(undefined)}
            className={`cursor-pointer ${TEXT_BUTTON}`}
          >
            Close
          </button>
        </div>
        {(failed || saved.warnings.length > 0) && <SavedNotes result={failed ?? saved} />}
      </div>
    </div>
  );
}
