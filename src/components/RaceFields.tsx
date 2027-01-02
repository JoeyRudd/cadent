import { INPUT } from "@/components/iconButton";
import { distance, type Units } from "@/lib/format";
import type { Plan } from "@/lib/plan";

const RACES: [number, string][] = [
  [5000, "5K"],
  [10000, "10K"],
  [21097, "Half marathon"],
  [42195, "Marathon"],
];

const LABEL = "flex flex-col gap-1.5 text-sm";

/** A plan's name, race and goal time as form fields; raceIn reads them back. `race` fills them in. */
export function RaceFields({ name, race, units, today }: { name: string; race?: Plan["race"]; units: Units; today: string }) {
  const races = !race || RACES.some(([m]) => m === race.distance_m) ? RACES : [...RACES, [race.distance_m, distance(race.distance_m, units)] as const];
  return (
    <>
      <label className={LABEL}>
        Name
        <input name="name" defaultValue={name} required maxLength={100} className={INPUT} />
      </label>
      <label className={LABEL}>
        Race day
        <input name="date" type="date" defaultValue={race?.date} min={race && race.date < today ? race.date : today} required className={`${INPUT} w-full`} />
      </label>
      <label className={LABEL}>
        Race distance
        <select name="distance" defaultValue={race?.distance_m ?? 21097} className={INPUT}>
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
          <NumberField name="hours" label="Hours" value={race && Math.floor(race.goal_time_s / 3600)} max={99} />
          <NumberField name="minutes" label="Minutes" value={race && Math.floor((race.goal_time_s % 3600) / 60)} max={59} />
        </div>
      </fieldset>
    </>
  );
}

/** The race in a form with RaceFields. `seconds` is the part of the goal time the fields don't show. */
export function raceIn(form: FormData, seconds = 0): Plan["race"] {
  const num = (key: string) => Number(form.get(key));
  return { date: String(form.get("date")), distance_m: num("distance"), goal_time_s: num("hours") * 3600 + num("minutes") * 60 + seconds };
}

export function NumberField({ name, label, value, min = 0, max }: { name: string; label: string; value?: number; min?: number; max: number }) {
  return (
    <label className="flex flex-col gap-1 text-sm text-muted">
      {label}
      <input name={name} type="number" inputMode="numeric" defaultValue={value} min={min} max={max} required className={`${INPUT} w-full`} />
    </label>
  );
}
