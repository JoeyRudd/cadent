import { clock, zoneLabel } from "@/lib/format";
import type { ZoneBand } from "@/lib/run";

/**
 * "Zone 2 · 142–158", "Below Zone 1 · under 126", "Above Zone 4 · 189+". A gap the plan skipped a
 * number for, between z2 and z4, is "Zone 3 (not in plan)"; any other gap is "Between zones".
 */
function bandLabel(band: ZoneBand, bands: ZoneBand[]): { name: string; bpm: string } {
  if (band.zone) return { name: zoneLabel(band.zone), bpm: `${band.lo}–${band.hi}` };
  const zones = bands.filter((b) => b.zone);
  if (band.hi === Infinity) return { name: `Above ${zoneLabel(zones.at(-1)!.zone!)}`, bpm: `${band.lo}+` };
  if (band.lo === 0) return { name: `Below ${zoneLabel(zones[0].zone!)}`, bpm: `under ${band.hi}` };
  const [below, above] = [bands.find((b) => b.hi === band.lo), bands.find((b) => b.lo === band.hi)];
  const [n, m] = [below?.zone, above?.zone].map((z) => Number(z?.replace(/^z/, "")));
  const name = m - n === 2 ? `${zoneLabel(`z${n + 1}`)} (not in plan)` : "Between zones";
  return { name, bpm: `${band.lo}–${band.hi}` };
}

// The accent from faint to full, lightest for the lowest band: the bar reads as easy to hard.
const TONES = ["bg-accent/20", "bg-accent/35", "bg-accent/50", "bg-accent/70", "bg-accent/85", "bg-accent"];

// Time in each heart rate band as one bar split by share, then a row per band you spent time in; the
// rest are named on one quiet line. The rows carry the meaning, the planned zone included, not the colour.
export function ZoneTime({ bands, planned }: { bands: ZoneBand[]; planned?: string }) {
  const total = bands.reduce((sum, b) => sum + b.seconds, 0);
  if (total === 0) return null;
  const rows = bands
    .filter((b) => b.seconds > 0)
    .map((band) => {
      const isPlanned = band.zone !== undefined && band.zone === planned;
      // Shaded by where the band sits among all of them, so a zone keeps its shade from run to run.
      const tone = TONES[Math.round((bands.indexOf(band) * (TONES.length - 1)) / Math.max(1, bands.length - 1))];
      return { band, ...bandLabel(band, bands), share: Math.round((band.seconds / total) * 100), isPlanned, tone };
    });
  const unused = bands.filter((b) => b.zone && b.seconds === 0).map((b) => zoneLabel(b.zone!));

  return (
    <div>
      <div aria-hidden className="flex h-3 gap-0.5 overflow-hidden rounded-full">
        {rows.map(({ band, tone }) => (
          <div key={band.lo} className={`h-full ${tone}`} style={{ flexGrow: band.seconds }} />
        ))}
      </div>
      <ul className="mt-3 flex flex-col">
        {rows.map(({ band, name, bpm, share, isPlanned, tone }) => (
          <li key={band.lo} className="flex items-baseline gap-2 py-1.5 text-sm">
            <span aria-hidden className={`size-2 shrink-0 self-center rounded-full ${tone}`} />
            <p className="flex-1">
              <span className="font-medium">{name}</span> <span className="text-muted">{bpm}</span>
              {isPlanned && <span className="text-muted"> · planned</span>}
            </p>
            <p className="text-right font-semibold">
              {clock(band.seconds)} <span className="inline-block w-10 text-right font-normal text-muted">{share}%</span>
            </p>
          </li>
        ))}
      </ul>
      {unused.length > 0 && <p className="mt-1 text-xs text-muted">No time in {unused.join(" or ")}.</p>}
    </div>
  );
}
