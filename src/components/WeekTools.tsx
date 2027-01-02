"use client";

import { useRef, useState, useTransition } from "react";

import { BottomSheet, type SheetHandle } from "@/components/BottomSheet";
import { SECONDARY_BUTTON } from "@/components/iconButton";
import { SavedNotes } from "@/components/SafetyNote";
import type { PlanEdit } from "@/lib/planedit";

/** The plan editor's buttons for a whole week: make it lighter, copy it to the next ones, or remove the last one. */
export function WeekTools({
  start,
  lighter,
  copies,
  removable,
  edit,
}: {
  start: string;
  /** It's a lighter week already. */
  lighter: boolean;
  /** How many weeks after it, before race week, it can be copied to. */
  copies: number;
  removable: boolean;
  edit: (edit: PlanEdit) => Promise<{ error: string } | { warnings: string[] }>;
}) {
  const sheet = useRef<SheetHandle>(null);
  const [result, setResult] = useState<{ error: string } | { warnings: string[] }>();
  const [pending, begin] = useTransition();
  const run = (change: PlanEdit) =>
    begin(async () => {
      setResult(await edit(change));
      sheet.current?.close();
    });
  const counts = [...new Set([1, 2, 4, copies])].filter((n) => n > 0 && n <= copies).sort((a, b) => a - b);

  return (
    <section>
      <h2 className="text-lg font-semibold">This week</h2>
      <div className="mt-3 flex flex-wrap gap-2.5">
        <button type="button" disabled={pending || lighter} onClick={() => run({ kind: "lighter", start })} className={`flex-1 cursor-pointer whitespace-nowrap ${SECONDARY_BUTTON}`}>
          {lighter ? "Lighter week" : "Make lighter"}
        </button>
        {copies > 0 && (
          <button type="button" disabled={pending} onClick={(e) => sheet.current?.open(e.currentTarget)} className={`flex-1 cursor-pointer whitespace-nowrap ${SECONDARY_BUTTON}`}>
            Copy to…
          </button>
        )}
        {removable && (
          <button type="button" disabled={pending} onClick={() => run({ kind: "removeWeek", start })} className={`flex-1 cursor-pointer whitespace-nowrap ${SECONDARY_BUTTON}`}>
            Remove week
          </button>
        )}
      </div>
      {!lighter && <p className="mt-2 text-sm text-muted">Lighter takes about a quarter off each run.</p>}
      <div className="mt-3 empty:hidden">
        <SavedNotes result={result} />
      </div>

      <BottomSheet ref={sheet} title="Copy this week">
        <p className="text-muted">Replaces the runs and lifts in the weeks after it. Race week stays as it is.</p>
        <div className="flex flex-col gap-2.5">
          {counts.map((n) => (
            <button key={n} type="button" disabled={pending} onClick={() => run({ kind: "copy", start, weeks: n })} className={`cursor-pointer ${SECONDARY_BUTTON}`}>
              {n === copies && n > 4 ? "Every week up to race week" : n === 1 ? "Next week" : `Next ${n} weeks`}
            </button>
          ))}
        </div>
      </BottomSheet>
    </section>
  );
}
