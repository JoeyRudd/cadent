"use client";

import { useRef, useState, useTransition } from "react";

import { BottomSheet, type SheetHandle } from "@/components/BottomSheet";
import { PRIMARY_BUTTON, SECONDARY_BUTTON, TEXT_BUTTON } from "@/components/iconButton";
import { SafetyNote, SavedNotes } from "@/components/SafetyNote";

type Result = { error: string } | { warnings: string[]; applied?: string };

/** One line of the review: the day or part of the plan, and what it was and is. */
export type Change = { key: string; label: string; was?: string; now: string };

/** How many changes and notes the review lists before it only counts the rest. */
const MAX_SHOWN = 40;
const MAX_NOTES = 6;

/** The plan editor's foot: undo, and a review of every change with the button that makes them the plan. */
export function DraftBar({
  version,
  changes,
  errors,
  warnings,
  clashes,
  undo,
  apply,
  discard,
  goBack,
}: {
  /** The draft's, or undefined when there's none. */
  version?: string;
  changes: Change[];
  /** The safety rules' notes: with any in `errors` the draft can't be used. */
  errors: string[];
  warnings: string[];
  /** Days changed in the plan too since the draft was started. */
  clashes: string[];
  /** Undefined when there's nothing to undo. */
  undo?: () => Promise<{ error: string } | undefined>;
  apply: () => Promise<Result>;
  discard: () => Promise<{ error: string } | undefined>;
  /** Puts back the plan the draft replaced, offered right after it's used. `applied` is what `apply` came back with. */
  goBack: (applied: string) => Promise<Result>;
}) {
  const sheet = useRef<SheetHandle>(null);
  const [asking, setAsking] = useState(false);
  // What the last button did, and the draft it did it to.
  const [said, setSaid] = useState<{ text?: string; applied?: string; version?: string }>();
  const [failed, setFailed] = useState<{ error: string }>();
  const [pending, start] = useTransition();
  const count = changes.length;
  const notes = [...errors, ...warnings];
  // Until the next change starts a new draft.
  const { text, applied } = (count === 0 && (version === undefined || version === said?.version) && said) || {};

  function run(action: () => Promise<Result | undefined>, done?: string) {
    start(async () => {
      const result = await action();
      if (result && "error" in result) return setFailed(result);
      setFailed(undefined);
      setSaid({ text: done, version, applied: result && "applied" in result ? result.applied : undefined });
      sheet.current?.close();
    });
  }

  return (
    <div className="sticky bottom-tabbar z-10 bg-surface">
      <div className="mx-auto w-full max-w-md space-y-2 px-6 py-3 md:max-w-xl">
        <p role="status" className="text-center text-sm text-muted">
          {count > 0 ? "Saved as a draft. Your plan hasn't changed yet." : text}
        </p>
        <SavedNotes result={failed} />
        <div className="flex gap-2">
          {applied ? (
            <button type="button" disabled={pending} onClick={() => run(() => goBack(applied), "Your plan is back as it was.")} className={`flex-1 cursor-pointer ${SECONDARY_BUTTON}`}>
              {pending ? "Undoing…" : "Undo"}
            </button>
          ) : (
            <>
              <button type="button" disabled={pending || !undo} onClick={() => undo && run(undo)} className={`h-13 cursor-pointer disabled:opacity-50 ${TEXT_BUTTON}`}>
                Undo
              </button>
              <button type="button" disabled={pending || count === 0} onClick={(e) => sheet.current?.open(e.currentTarget)} className={`flex-1 cursor-pointer ${PRIMARY_BUTTON}`}>
                {count === 0 ? "No changes yet" : `Review ${counted(count)}`}
              </button>
            </>
          )}
        </div>
      </div>

      <BottomSheet
        ref={sheet}
        title={counted(count)}
        onClosed={() => {
          setAsking(false);
          setFailed(undefined);
        }}
      >
        {notes.length > 0 && (
          <div className="space-y-2">
            {notes.slice(0, MAX_NOTES).map((note) => (
              <SafetyNote key={note}>{note}</SafetyNote>
            ))}
            {notes.length > MAX_NOTES && <p className="text-sm text-muted">And {notes.length - MAX_NOTES} more safety notes.</p>}
          </div>
        )}
        {clashes.length > 0 && <p className="text-sm text-muted">You also changed {clashes.join(", ")} outside this draft. The draft&apos;s version is the one shown here.</p>}
        <ul className="space-y-3">
          {changes.slice(0, MAX_SHOWN).map(({ key, label, was, now }) => (
            <li key={key} className="flex gap-3">
              <span className="w-24 shrink-0 text-sm text-muted">{label}</span>
              <span className="min-w-0 flex-1 wrap-anywhere">
                {was && (
                  <span className="block text-sm text-muted">
                    <span className="sr-only">Was </span>
                    <s>{was}</s>
                  </span>
                )}
                <span className="block font-medium">{now}</span>
              </span>
            </li>
          ))}
        </ul>
        {count > MAX_SHOWN && <p className="text-sm text-muted">And {count - MAX_SHOWN} more.</p>}
        <SavedNotes result={failed} />
        {errors.length > 0 && <p className="text-sm text-muted">Shorten the runs over the limit to use this plan.</p>}
        {asking ? (
          <section aria-label="Discard draft" className="flex flex-col gap-3">
            <p className="text-sm text-muted">Discard {counted(count)}? Your plan stays as it is.</p>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" disabled={pending} onClick={() => setAsking(false)} className={`cursor-pointer ${SECONDARY_BUTTON}`}>
                Keep them
              </button>
              <button type="button" disabled={pending} onClick={() => run(discard, "Draft discarded.")} className={`cursor-pointer ${PRIMARY_BUTTON}`}>
                Discard
              </button>
            </div>
          </section>
        ) : (
          <div className="flex flex-col gap-2.5">
            <button type="button" disabled={pending || errors.length > 0} onClick={() => run(apply, "Your plan is updated.")} className={`cursor-pointer ${PRIMARY_BUTTON}`}>
              {pending ? "Saving…" : "Use this plan"}
            </button>
            <button type="button" disabled={pending} onClick={() => setAsking(true)} className={`cursor-pointer ${SECONDARY_BUTTON}`}>
              Discard draft
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}

const counted = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`;
