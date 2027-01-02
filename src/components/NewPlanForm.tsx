"use client";

import { useState, useTransition } from "react";

import { startPlan } from "@/app/plan/actions";
import { INPUT, PRIMARY_BUTTON } from "@/components/iconButton";
import { RaceFields, raceIn } from "@/components/RaceFields";
import { SavedNotes } from "@/components/SafetyNote";
import { METRES, type Units } from "@/lib/format";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Starts a plan from the race and one typical week, as a draft. `draft` is the version of the one it would replace. */
export function NewPlanForm({ units, today, draft }: { units: Units; today: string; draft?: string }) {
  const [failed, setFailed] = useState<{ error: string }>();
  const [pending, start] = useTransition();

  function onSubmit(form: FormData) {
    start(async () =>
      setFailed(
        await startPlan(draft, {
          name: String(form.get("name")),
          race: raceIn(form),
          week: DAYS.map((day) => Math.round(Number(form.get(day)) * METRES[units])),
          cutbacks: form.has("cutbacks"),
        }),
      ),
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(new FormData(e.currentTarget));
      }}
      className="flex flex-col gap-8"
    >
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Your race</h2>
        <RaceFields name="My plan" units={units} today={today} />
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">A typical week</h2>
        <p className="text-sm text-muted">How far you run each day, in {units}. Leave rest days empty. The longest is your long run.</p>
        {DAYS.map((day) => (
          <label key={day} className="flex items-center gap-3">
            <span className="flex-1">{day}</span>
            <input name={day} type="number" inputMode="decimal" step="any" min={0} placeholder="Rest" className={`${INPUT} w-28 text-right`} />
            <span className="w-6 text-sm text-muted">{units}</span>
          </label>
        ))}
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input name="cutbacks" type="checkbox" defaultChecked className="size-5 accent-accent" />
          Make every fourth week lighter
        </label>
      </section>
      <section className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          Cadent repeats this week up to your race, and the last week before it keeps only the easy runs. It opens as a draft{draft && ", in place of the one you have"}, so you can change any week before you use it.
        </p>
        <SavedNotes result={failed} />
        <button type="submit" disabled={pending} className={`cursor-pointer ${PRIMARY_BUTTON}`}>
          {pending ? "Building…" : "Build my plan"}
        </button>
      </section>
    </form>
  );
}
