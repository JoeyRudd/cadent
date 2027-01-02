"use client";

import { useRef, useState, useTransition } from "react";

import type { SheetHandle } from "@/components/BottomSheet";
import { PRIMARY_BUTTON } from "@/components/iconButton";
import { NumberField, RaceFields, raceIn } from "@/components/RaceFields";
import { SavedNotes } from "@/components/SafetyNote";
import { SheetRow } from "@/components/SheetRow";
import type { Units } from "@/lib/format";
import type { Plan } from "@/lib/plan";
import type { PlanEdit } from "@/lib/planedit";

/** The plan's own details: its name, race and goal, and heart rate zones, saved to the draft together. */
export function PlanDetails({
  name,
  race,
  zones,
  units,
  today,
  edit,
}: Pick<Plan, "name" | "race" | "zones"> & { units: Units; today: string; edit: (edit: PlanEdit) => Promise<{ error: string } | { warnings: string[] }> }) {
  const sheet = useRef<SheetHandle>(null);
  const [failed, setFailed] = useState<{ error: string }>();
  const [pending, start] = useTransition();
  const seconds = race.goal_time_s % 60;

  function onSubmit(form: FormData) {
    const num = (key: string) => Number(form.get(key));
    start(async () => {
      const result = await edit({
        kind: "details",
        name: String(form.get("name")),
        race: raceIn(form, seconds),
        zones: Object.fromEntries(Object.keys(zones).map((zone) => [zone, [num(`${zone} low`), num(`${zone} high`)]])),
      });
      if ("error" in result) return setFailed(result);
      setFailed(undefined);
      sheet.current?.close();
    });
  }

  return (
    <SheetRow ref={sheet} label="Plan details" title="Plan details">
      <form
        // Afresh once what's saved changes: the fields keep what was typed otherwise.
        key={JSON.stringify([name, race, zones])}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(new FormData(e.currentTarget));
        }}
        className="flex flex-col gap-4"
      >
        <RaceFields name={name} race={race} units={units} today={today} />
        {Object.entries(zones).map(([zone, [low, high]]) => (
          <fieldset key={zone}>
            <legend className="mb-1.5 text-sm">Zone {zone.replace(/^z/i, "")}, beats per minute</legend>
            <div className="grid grid-cols-2 gap-2.5">
              <NumberField name={`${zone} low`} label="From" value={low} min={30} max={250} />
              <NumberField name={`${zone} high`} label="To" value={high} min={30} max={250} />
            </div>
          </fieldset>
        ))}
        <SavedNotes result={failed} />
        <button type="submit" disabled={pending} className={`cursor-pointer ${PRIMARY_BUTTON}`}>
          {pending ? "Saving…" : "Save to draft"}
        </button>
      </form>
    </SheetRow>
  );
}
