"use client";

import { useRef, useState, useTransition } from "react";

import { removeShoe, saveShoe, setRetired } from "@/app/shoes/actions";
import type { SheetHandle } from "@/components/BottomSheet";
import { Chevron } from "@/components/Chevron";
import { INPUT, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/iconButton";
import { SheetRow } from "@/components/SheetRow";
import { dist, longTime, METRES, wholeDistance, type Units } from "@/lib/format";
import { BRANDS, SHOE_KINDS, shoeName, wornTime, type WornShoe } from "@/lib/shoekinds";

type Shared = { units: Units; /** The runner's usual pace, for the time already on a pair. */ pace_s_per_km: number };

/** "Add shoes" and its sheet. A `first` pair starts as the usual one for every kind of run. */
export function AddShoes({ first, ...shared }: Shared & { first: boolean }) {
  const sheet = useRef<SheetHandle>(null);
  // Counts the pairs added, so the form starts afresh for the next one.
  const [added, setAdded] = useState(0);
  return (
    <SheetRow label="Add shoes" title="Add shoes" button={first || "text"} ref={sheet}>
      <ShoeForm
        key={`${added} ${shared.units}`}
        {...shared}
        first={first}
        onSaved={() => {
          sheet.current?.close();
          setAdded(added + 1);
        }}
      />
    </SheetRow>
  );
}

/** A pair's row, `share` of the most used one's distance as its bar, opening its sheet to edit or retire it. */
export function ShoeRow({ shoe, share, next, ...shared }: Shared & { shoe: WornShoe; share: number; next?: boolean }) {
  const sheet = useRef<SheetHandle>(null);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const time = wornTime(shoe);

  function run(action: () => ReturnType<typeof setRetired>) {
    start(async () => {
      const failed = await action();
      setError(failed?.error);
      if (!failed) sheet.current?.close();
    });
  }

  return (
    <SheetRow
      label={shoeName(shoe)}
      title={shoeName(shoe)}
      ref={sheet}
      face={
        <span className="flex flex-1 flex-col gap-2">
          <span className="flex items-center gap-2">
            <span className="min-w-0 flex-1">
              <span className="block font-medium wrap-anywhere">{shoe.model}</span>
              <span className="block text-sm text-muted">
                {shoe.brand}, {time}
              </span>
            </span>
            <span className="font-semibold whitespace-nowrap">{wholeDistance(shoe.distance_m, shared.units)}</span>
            <Chevron />
          </span>
          <span aria-hidden="true" className="block h-1.5 rounded-full bg-soft">
            <span className={`block h-full rounded-full ${next ? "bg-accent" : "bg-quiet"}`} style={{ width: `${share * 100}%` }} />
          </span>
        </span>
      }
    >
      <div>
        <p className="text-5xl font-semibold tracking-tight">{wholeDistance(shoe.distance_m, shared.units)}</p>
        <p className="mt-1 text-muted">
          {time}, {shoe.runs} {shoe.runs === 1 ? "run" : "runs"} in Cadent
        </p>
      </div>
      {/* Keyed: Next keeps a visited page's state, and a distance typed in km must not be sent as miles. */}
      <ShoeForm key={shared.units} {...shared} shoe={shoe} onSaved={() => sheet.current?.close()} />
      <div className="-mt-2 flex flex-col gap-3">
        <button type="button" disabled={pending} onClick={() => run(() => setRetired(shoe.id, !shoe.retired))} className={`cursor-pointer ${SECONDARY_BUTTON}`}>
          {shoe.retired ? "Bring back" : "Retire"}
        </button>
        {shoe.runs === 0 && (
          <button type="button" disabled={pending} onClick={() => run(() => removeShoe(shoe.id))} className={`cursor-pointer ${SECONDARY_BUTTON}`}>
            Delete
          </button>
        )}
        <Problem error={error} />
      </div>
    </SheetRow>
  );
}

const OTHER = "other";

function ShoeForm({ shoe, first, units, pace_s_per_km, onSaved }: Shared & { shoe?: WornShoe; first?: boolean; onSaved: () => void }) {
  const listed = !shoe || BRANDS.some(({ names }) => (names as readonly string[]).includes(shoe.brand));
  const [brand, setBrand] = useState(listed ? (shoe?.brand ?? "") : OTHER);
  const [start, setStart] = useState(shoe?.start_m ? String(Number(dist(shoe.start_m, units))) : "");
  const [error, setError] = useState<string>();
  const [pending, begin] = useTransition();
  const start_m = Number(start) * METRES[units];

  return (
    <form
      // Not `action`: that empties the fields once it's done, even when the save was refused.
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        begin(async () => {
          const failed = await saveShoe(shoe?.id, form);
          setError(failed?.error);
          if (!failed) onSaved();
        });
      }}
      className="flex flex-col gap-4"
    >
      <label className="flex flex-col gap-1.5 text-sm">
        Brand
        <select name={brand === OTHER ? undefined : "brand"} required value={brand} onChange={(e) => setBrand(e.target.value)} className={INPUT}>
          <option value="" disabled>
            Pick a brand
          </option>
          {BRANDS.map(({ group, names }) => (
            <optgroup key={group} label={group}>
              {names.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </optgroup>
          ))}
          <option value={OTHER}>Another brand</option>
        </select>
      </label>
      {brand === OTHER && (
        <label className="flex flex-col gap-1.5 text-sm">
          Brand name
          <input name="brand" required maxLength={40} defaultValue={listed ? "" : shoe?.brand} autoComplete="off" className={INPUT} />
        </label>
      )}
      <label className="flex flex-col gap-1.5 text-sm">
        Model
        <input name="model" required maxLength={60} defaultValue={shoe?.model} placeholder="Vomero Plus" autoComplete="off" className={INPUT} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm">
        {shoe ? "On them before Cadent" : "Already on them"}, {units}
        <input
          name="start"
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          placeholder="0"
          className={INPUT}
        />
        <span className="text-muted">
          {start_m > 0 ? `About ${longTime((start_m / 1000) * pace_s_per_km)} at your usual pace.` : "Leave empty for a new pair."}
        </span>
      </label>
      {!shoe && (
        <fieldset>
          <legend className="mb-2 text-sm">Wear them for</legend>
          <div className="flex flex-wrap gap-1.5">
            {SHOE_KINDS.map(({ kind, label }) => (
              <label
                key={kind}
                className="flex h-11 cursor-pointer items-center rounded-full bg-soft px-4 text-sm font-semibold text-muted has-checked:bg-action has-checked:text-on-action has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
              >
                <input type="checkbox" name="kind" value={kind} defaultChecked={first} className="sr-only" />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Problem error={error} />
      <button type="submit" disabled={pending} className={`cursor-pointer ${PRIMARY_BUTTON}`}>
        {pending ? "Saving…" : shoe ? "Save" : "Add shoes"}
      </button>
    </form>
  );
}

function Problem({ error }: { error?: string }) {
  return (
    error && (
      <p role="alert" className="text-sm text-off-plan">
        {error}
      </p>
    )
  );
}
