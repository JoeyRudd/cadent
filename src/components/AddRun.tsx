"use client";

import { useRef, useState, useTransition } from "react";

import type { DayResult } from "@/app/week/actions";
import { Segmented } from "@/components/ChoicePicker";
import { DIALOG, FOCUS_RING, PRIMARY_BUTTON, TEXT_BUTTON } from "@/components/iconButton";
import { lengthAt, LengthStepper, type Length } from "@/components/LengthStepper";
import { SavedNotes } from "@/components/SafetyNote";
import { shortDate, shortDayLabel } from "@/lib/format";
import type { AddType } from "@/lib/rundays";

/** A kind of run that can be added, and the length it starts from. */
export type AddChoice = { type: AddType; label: string; length: Length };

type Props = {
  date: string;
  choices: AddChoice[];
  action: (date: string, type: string, distance_m: number) => Promise<DayResult>;
  /** Told what the safety rules say once the run is saved, since the sheet closes. */
  onResult: (result: DayResult) => void;
};

/** "Add run" for a day with none: opens a sheet to pick its kind and length. */
export function AddRun(props: Props) {
  const sheet = useRef<HTMLDialogElement>(null);
  // Counts the times it's been closed, so the form starts afresh each time it's opened.
  const [closed, setClosed] = useState(0);
  const title = `add-run-${props.date}`;

  return (
    <>
      <button type="button" aria-label={`Add a run on ${shortDate(props.date)}`} onClick={() => sheet.current?.showModal()} className={`cursor-pointer ${TEXT_BUTTON}`}>
        Add run
      </button>
      <dialog
        ref={sheet}
        aria-labelledby={title}
        // A tap on the backdrop is a tap on the dialog itself, outside its content: that closes it.
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        onClose={() => setClosed((n) => n + 1)}
        className={DIALOG}
      >
        <AddForm key={closed} {...props} title={title} close={() => sheet.current?.close()} />
      </dialog>
    </>
  );
}

function AddForm({ date, choices, action, onResult, title, close }: Props & { title: string; close: () => void }) {
  const [type, setType] = useState<AddType>(choices[0].type);
  const [steps, setSteps] = useState(0);
  const [failed, setFailed] = useState<DayResult>();
  const [pending, start] = useTransition();
  const at = lengthAt(choices.find((c) => c.type === type)!.length, steps, false);

  function save() {
    start(async () => {
      const result = await action(date, type, at.metres);
      if ("error" in result) return setFailed(result);
      onResult(result);
      close();
    });
  }

  return (
    <div className="flex flex-col gap-5 px-6 pt-4 pb-8">
      <div className="flex items-center justify-between">
        <h2 id={title} className="text-lg font-semibold">
          Add run, {shortDayLabel(date)}
        </h2>
        <button type="button" onClick={close} className={`-mr-3 h-11 cursor-pointer rounded-full px-3 text-sm font-medium text-muted ${FOCUS_RING}`}>
          Cancel
        </button>
      </div>
      <Segmented
        legend="Kind of run"
        name={`${title}-type`}
        options={choices.map((c) => ({ value: c.type, label: c.label }))}
        value={type}
        onPick={(picked) => {
          setType(picked);
          setSteps(0);
          setFailed(undefined);
        }}
        disabled={pending}
      />
      <section className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold">Length</h3>
        <LengthStepper at={at} onStep={(by) => setSteps(steps + by)} />
      </section>
      <SavedNotes result={failed} />
      <button type="button" onClick={save} disabled={pending} className={`cursor-pointer ${PRIMARY_BUTTON}`}>
        {pending ? "Adding…" : "Add run"}
      </button>
    </div>
  );
}
