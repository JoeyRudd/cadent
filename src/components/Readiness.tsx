import Link from "next/link";

import { Chevron } from "@/components/Chevron";
import { ROW_LINK } from "@/components/iconButton";
import { Stat } from "@/components/Stat";
import { hoursMinutes } from "@/lib/format";
import type { HrvStatus, Readiness as ReadinessData } from "@/lib/wellness";

// Garmin's HRV status, said plainly. Only balanced is a clear go; the rest are gentle, not warnings.
export const BADGES: Record<HrvStatus, { label: string; className: string }> = {
  BALANCED: { label: "Good to go", className: "bg-on-plan-soft text-on-plan" },
  UNBALANCED: { label: "HRV unbalanced", className: "bg-off-plan-soft text-off-plan" },
  LOW: { label: "HRV low", className: "bg-off-plan-soft text-off-plan" },
  POOR: { label: "HRV poor", className: "bg-off-plan-soft text-off-plan" },
};

// Last night from Garmin at a glance: the HRV verdict, then HRV, sleep and resting heart rate side by
// side, each over its usual. The whole card opens Last night for the detail and the trend.
export function Readiness({ readiness }: { readiness: ReadinessData }) {
  const { status, hrv_ms, hrv_week_ms, sleep_s, usual_sleep_s, rhr, usual_rhr } = readiness;
  const badge = status && BADGES[status];

  return (
    <Link
      href="/night"
      className={`flex flex-col gap-3 rounded-card border border-line bg-surface p-4.5 ${ROW_LINK}`}
    >
      <div className="flex items-center gap-2">
        <h2 className="flex-1 font-semibold">Last night</h2>
        {badge && <p className={`rounded-full px-2.5 py-1 text-sm font-semibold ${badge.className}`}>{badge.label}</p>}
        <Chevron />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Stat value={hrv_ms !== null ? String(hrv_ms) : null} unit="ms" label="HRV" usual={hrv_week_ms !== null ? `avg ${hrv_week_ms}` : null} />
        <Stat
          value={sleep_s !== null ? hoursMinutes(sleep_s) : null}
          unit="h"
          label="Sleep"
          usual={usual_sleep_s !== null ? `usual ${hoursMinutes(usual_sleep_s)}` : null}
        />
        <Stat value={rhr !== null ? String(rhr) : null} unit="bpm" label="Resting HR" usual={usual_rhr !== null ? `usual ${usual_rhr}` : null} />
      </div>
    </Link>
  );
}
