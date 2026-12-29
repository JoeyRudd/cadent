"use client";

import Link from "next/link";
import { useOptimistic, useRef, useState, useTransition } from "react";

import { saveRunShoe } from "@/app/shoes/actions";
import type { SheetHandle } from "@/components/BottomSheet";
import { Chevron } from "@/components/Chevron";
import { ROW_LINK } from "@/components/iconButton";
import { SETTINGS_ROW, SettingsGroup } from "@/components/SettingsGroup";
import { SheetRow } from "@/components/SheetRow";
import { wholeDistance, type Units } from "@/lib/format";
import { DEEPER } from "@/lib/navigation";
import { shoeName, type WornShoe } from "@/lib/shoekinds";

type Props = {
  date: string;
  /** Every pair, retired ones too: the run may have been in one. */
  shoes: WornShoe[];
  worn?: string;
  /** Picked for this run, rather than the usual pair for its kind. */
  picked: boolean;
  /** The run's kind mid-sentence: "easy runs". */
  runs: string;
  units: Units;
};

/** The pair a run is in, before or after it's run: tapping it picks another for this run alone. */
export function RunShoes({ date, shoes, worn, picked, runs, units }: Props) {
  const sheet = useRef<SheetHandle>(null);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const [shown, show] = useOptimistic({ worn, picked });
  const shoe = shoes.find((s) => s.id === shown.worn);

  if (shoes.length === 0) {
    return (
      <SettingsGroup title="Shoes">
        <Link href="/shoes" transitionTypes={DEEPER} className={`${SETTINGS_ROW} ${ROW_LINK}`}>
          <span className="flex-1 font-medium">Track your shoes</span>
          <span className="font-medium text-accent">Add</span>
          <Chevron />
        </Link>
      </SettingsGroup>
    );
  }

  function pick(id: string | null) {
    start(async () => {
      show({ worn: id ?? undefined, picked: true });
      const failed = await saveRunShoe(date, id);
      setError(failed?.error);
      if (!failed) sheet.current?.close();
    });
  }

  return (
    <SettingsGroup title="Shoes">
      <SheetRow
        label="Shoes"
        title="Shoes for this run"
        ref={sheet}
        face={
          <>
            <span className="min-w-0 flex-1">
              <span className="block font-medium wrap-anywhere">{shoe ? shoeName(shoe) : "No shoes"}</span>
              <span className="block text-sm text-muted">{shown.picked ? "Picked for this run" : shoe ? `Your usual for ${runs}` : "Pick the pair you wore or will wear"}</span>
            </span>
            {shoe && <span className="whitespace-nowrap text-muted">{wholeDistance(shoe.distance_m, units)}</span>}
            <Chevron />
          </>
        }
      >
        <div className="-mx-3">
          {shoes
            .filter((s) => !s.retired || s.id === worn)
            .map((s) => (
              <Choice key={s.id} name={shoeName(s)} aside={wholeDistance(s.distance_m, units)} chosen={s === shoe} disabled={pending} onPick={() => pick(s.id)} />
            ))}
          <Choice name="No shoes" chosen={!shoe} disabled={pending} onPick={() => pick(null)} />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-off-plan">
            {error}
          </p>
        ) : (
          <p className="text-sm text-muted">Changes this run only.</p>
        )}
      </SheetRow>
    </SettingsGroup>
  );
}

function Choice({ name, aside, chosen, disabled, onPick }: { name: string; aside?: string; chosen: boolean; disabled: boolean; onPick: () => void }) {
  return (
    <button type="button" aria-pressed={chosen} disabled={disabled} onClick={onPick} className={`cursor-pointer ${SETTINGS_ROW} ${ROW_LINK}`}>
      <span className="min-w-0 flex-1 font-medium wrap-anywhere">{name}</span>
      {aside && <span className="whitespace-nowrap text-muted">{aside}</span>}
      <svg
        aria-hidden="true"
        className={`size-5 shrink-0 text-accent ${chosen ? "" : "invisible"}`}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </button>
  );
}
