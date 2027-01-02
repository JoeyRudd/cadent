"use client";

import { useRef, useState, useTransition } from "react";

import type { SheetHandle } from "@/components/BottomSheet";
import { INPUT, PRIMARY_BUTTON } from "@/components/iconButton";
import { SavedNotes } from "@/components/SafetyNote";
import { SheetRow } from "@/components/SheetRow";
import { distance, type Units } from "@/lib/format";
import type { Plan } from "@/lib/plan";
import type { PlanEdit } from "@/lib/planedit";

const RACES: [number, string][] = [
  [5000, "5K"],
  [10000, "10K"],
  [21097, "Half marathon"],
  [42195, "Marathon"],
];

const LABEL = "flex flex-col gap-1.5 text-sm";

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
  const races = RACES.some(([m]) => m === race.distance_m) ? RACES : [...RACES, [race.distance_m, distance(race.distance_m, units)] as const];
  const seconds = race.goal_time_s % 60;

  function onSubmit(form: FormData) {
    const num = (key: string) => Number(form.get(key));
    start(async () => {
      const result = await edit({
        kind: "details",
        name: String(form.get("name")),
        race: { date: String(form.get("date")), distance_m: num("distance"), goal_time_s: num("hours") * 3600 + num("minutes") * 60 + seconds },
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
        <label className={LABEL}>
          Name
          <input name="name" defaultValue={name} required maxLength={100} className={INPUT} />
        </label>
        <label className={LABEL}>
          Race day
          <input name="date" type="date" defaultValue={race.date} min={race.date < today ? race.date : today} required className={`${INPUT} w-full`} />
        </label>
        <label className={LABEL}>
          Race distance
          <select name="distance" defaultValue={race.distance_m} className={INPUT}>
            {races.map(([metres, label]) => (
              <option key={metres} value={metres}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend className="mb-1.5 text-sm">Goal time</legend>
          <div className="grid grid-cols-2 gap-2.5">
            <NumberField name="hours" label="Hours" value={Math.floor(race.goal_time_s / 3600)} max={99} />
            <NumberField name="minutes" label="Minutes" value={Math.floor((race.goal_time_s % 3600) / 60)} max={59} />
          </div>
        </fieldset>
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

function NumberField({ name, label, value, min = 0, max }: { name: string; label: string; value: number; min?: number; max: number }) {
  return (
    <label className="flex flex-col gap-1 text-sm text-muted">
      {label}
      <input name={name} type="number" inputMode="numeric" defaultValue={value} min={min} max={max} required className={`${INPUT} w-full`} />
    </label>
  );
}
