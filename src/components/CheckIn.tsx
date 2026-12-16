"use client";

import { useActionState, useState } from "react";

import { PRIMARY_BUTTON } from "@/components/iconButton";
import type { CheckIn as Saved, CheckInState } from "@/lib/checkins";

// An option not picked.
const IDLE = "border border-line bg-surface text-ink";

// Foster's modified CR-10 anchors (Foster et al. 2001), effort 1 first. The scale words only some numbers;
// 6, 8 and 9 are described by the anchors either side.
const ANCHORS = [
  "very, very easy",
  "easy",
  "moderate",
  "somewhat hard",
  "hard",
  "between hard and very hard",
  "very hard",
  "between very hard and maximal",
  "between very hard and maximal",
  "maximal",
];

// After a run: how hard it felt (1–10) and whether anything hurt. Client-side for the selections.
// `saved` is the day's earlier check-in, which the form starts from.
export function CheckIn({
  action,
  saved,
}: {
  action: (prev: CheckInState, form: FormData) => Promise<CheckInState>;
  saved?: Saved;
}) {
  const [state, formAction, pending] = useActionState(action, { saved });
  const [effort, setEffort] = useState(saved?.effort);
  const [pain, setPain] = useState(saved?.pain);
  const unchanged = state.saved !== undefined && state.saved.effort === effort && state.saved.pain === pain;

  return (
    <form action={formAction} className="flex flex-col gap-3 border-y border-line py-5">
      <h2 className="font-semibold">How did it feel?</h2>

      <div role="radiogroup" aria-label="Effort" className="grid grid-cols-5 gap-2">
        {ANCHORS.map((anchor, i) => {
          const n = i + 1;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={effort === n}
              aria-label={`Effort ${n} of 10, ${anchor}`}
              onClick={() => setEffort(n)}
              className={`h-11 rounded-lg text-sm font-semibold active:opacity-70 ${
                effort === n ? "bg-accent text-on-accent" : IDLE
              }`}
            >
              {n}
            </button>
          );
        })}
      </div>
      <p className="-mt-1 text-sm text-muted">
        {effort === undefined ? (
          `1 is ${ANCHORS[0]}; 10 is ${ANCHORS[9]}.`
        ) : (
          <>
            <span className="font-semibold text-ink">{effort}</span>: {ANCHORS[effort - 1]}
          </>
        )}
      </p>

      <div className="flex items-center justify-between gap-2">
        <p id="pain" className="text-sm">
          Any pain (not soreness)?
        </p>
        <div role="radiogroup" aria-labelledby="pain" className="flex gap-1.5">
          <button
            type="button"
            role="radio"
            aria-checked={pain === false}
            onClick={() => setPain(false)}
            className={`h-11 rounded-full px-4 text-sm font-semibold active:opacity-70 ${
              pain === false ? "bg-on-plan-soft text-on-plan" : IDLE
            }`}
          >
            No
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={pain === true}
            onClick={() => setPain(true)}
            className={`h-11 rounded-full px-4 text-sm font-semibold active:opacity-70 ${
              pain === true ? "border border-warning text-warning" : IDLE
            }`}
          >
            Yes
          </button>
        </div>
      </div>

      <input type="hidden" name="effort" value={effort ?? ""} />
      <input type="hidden" name="pain" value={pain === undefined ? "" : Number(pain)} />
      <button
        type="submit"
        disabled={effort === undefined || pain === undefined || pending || unchanged}
        className={PRIMARY_BUTTON}
      >
        {pending ? "Saving…" : unchanged ? "Saved" : "Save check-in"}
      </button>
      {state.error && (
        <p role="alert" className="text-sm text-off-plan">
          {state.error}
        </p>
      )}
    </form>
  );
}
