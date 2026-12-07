import { hoursMinutes } from "@/lib/format";
import type { HrvStatus, Readiness as ReadinessData } from "@/lib/wellness";

// Garmin's HRV status, said plainly. Only balanced is a clear go; the rest are gentle, not warnings.
const BADGES: Record<HrvStatus, { label: string; className: string }> = {
  BALANCED: { label: "Good to go", className: "bg-on-plan-soft text-on-plan" },
  UNBALANCED: { label: "HRV unbalanced", className: "bg-off-plan-soft text-off-plan" },
  LOW: { label: "HRV low", className: "bg-off-plan-soft text-off-plan" },
  POOR: { label: "HRV poor", className: "bg-off-plan-soft text-off-plan" },
};

// Last night from Garmin in two lines: the HRV verdict, then HRV, sleep and resting heart rate, each with its usual.
export function Readiness({ readiness }: { readiness: ReadinessData }) {
  const { status, hrv_ms, hrv_week_ms, sleep_s, usual_sleep_s, rhr, usual_rhr } = readiness;
  const badge = status && BADGES[status];
  const facts = [
    hrv_ms !== null && `HRV ${hrv_ms} ms${hrv_week_ms !== null ? ` (avg ${hrv_week_ms})` : ""}`,
    sleep_s !== null && `Sleep ${hoursMinutes(sleep_s)}${usual_sleep_s !== null ? ` (usual ${hoursMinutes(usual_sleep_s)})` : ""}`,
    rhr !== null && `Resting HR ${rhr}${usual_rhr !== null ? ` (usual ${usual_rhr})` : ""}`,
  ].filter((fact): fact is string => !!fact);

  return (
    <section className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4.5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Last night</h2>
        {badge && <p className={`rounded-full px-2.5 py-1 text-sm font-semibold ${badge.className}`}>{badge.label}</p>}
      </div>
      {facts.length > 0 && (
        <ul className="text-sm text-muted">
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
