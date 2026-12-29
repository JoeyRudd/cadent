import Link from "next/link";

import { Chevron } from "@/components/Chevron";
import { Figure } from "@/components/Figure";
import { ROW_LINK } from "@/components/iconButton";
import { hoursMinutes } from "@/lib/format";
import { DEEPER } from "@/lib/navigation";
import type { HrvStatus, Readiness as ReadinessData } from "@/lib/wellness";

// Garmin's HRV status, said plainly. Only balanced is a clear go; the rest are gentle, not warnings.
export const BADGES: Record<HrvStatus, { label: string; good: boolean }> = {
  BALANCED: { label: "Good to go", good: true },
  UNBALANCED: { label: "HRV unbalanced", good: false },
  LOW: { label: "HRV low", good: false },
  POOR: { label: "HRV poor", good: false },
};

// Last night from Garmin at a glance: the HRV verdict as the heading, then sleep, HRV and resting heart
// rate side by side, each over its usual. All of it opens Last night for the detail and the trend.
export function Readiness({ readiness }: { readiness: ReadinessData }) {
  const { status, hrv_ms, hrv_week_ms, sleep_s, usual_sleep_s, rhr, usual_rhr } = readiness;
  const badge = status && BADGES[status];

  return (
    <Link href="/night" transitionTypes={DEEPER} className={`-m-3 flex flex-col gap-3.5 rounded-card p-3 ${ROW_LINK}`}>
      <div className="flex items-center gap-1">
        <h2 className={`flex-1 text-lg font-semibold ${badge && !badge.good ? "text-off-plan" : ""}`}>{badge?.label ?? "Last night"}</h2>
        {badge && <span className="text-sm text-muted">Last night</span>}
        <Chevron />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Figure
          value={sleep_s !== null ? hoursMinutes(sleep_s) : null}
          unit="h"
          label={`Sleep${usual_sleep_s !== null ? `, usual ${hoursMinutes(usual_sleep_s)}` : ""}`}
        />
        <Figure value={hrv_ms} unit="ms" label={`HRV${hrv_week_ms !== null ? `, avg ${hrv_week_ms}` : ""}`} />
        <Figure value={rhr} unit="bpm" label={`Resting${usual_rhr !== null ? `, usual ${usual_rhr}` : ""}`} />
      </div>
    </Link>
  );
}
