"use client";

import { useState } from "react";

import { NightChart } from "@/components/charts/NightChart";
import { NightHistory } from "@/components/charts/NightHistory";
import { hoursMinutes } from "@/lib/format";
import { rhrNote, sleepNote, type Measure, type Night } from "@/lib/night";
import type { Trend } from "@/lib/wellness";

/**
 * Last night's HRV, sleep and resting heart rate. Picking one shows how it went through the night, then the
 * two weeks before: one measure at a time, so each chart has one thing to say.
 */
export function NightMeasures({ trend, night, timeZone }: { trend: Trend; night?: Night; timeZone: string }) {
  // The first with anything to draw: some watches don't record HRV.
  const [measure, setMeasure] = useState<Measure>(() => {
    const has = (key: "hrv_ms" | "sleep_s") => trend.nights.some((n) => n[key] !== null);
    return has("hrv_ms") ? "hrv" : has("sleep_s") ? "sleep" : "rhr";
  });
  const last = trend.nights[trend.nights.length - 1];
  const tabs = [
    { measure: "hrv", label: "HRV", value: last.hrv_ms, unit: "ms", usual: last.hrv_week_ms !== null && `avg ${last.hrv_week_ms}`, note: undefined },
    {
      measure: "sleep",
      label: "Sleep",
      value: last.sleep_s !== null ? hoursMinutes(last.sleep_s) : null,
      unit: "h",
      usual: trend.usual_sleep_s !== null && `usual ${hoursMinutes(trend.usual_sleep_s)}`,
      note: sleepNote(last.sleep_s, trend.usual_sleep_s),
    },
    { measure: "rhr", label: "Resting HR", value: last.rhr, unit: "bpm", usual: trend.usual_rhr !== null && `usual ${trend.usual_rhr}`, note: rhrNote(last.rhr, trend.usual_rhr) },
  ] as const;

  return (
    <>
      <fieldset className="grid grid-cols-3 gap-1 rounded-card bg-surface p-1">
        <legend className="sr-only">Measure to show</legend>
        {tabs.map((tab) => {
          const selected = tab.measure === measure;
          return (
            <label
              key={tab.measure}
              className={`flex cursor-pointer flex-col gap-0.5 rounded-card px-3 py-2.5 has-focus-visible:outline-2 has-focus-visible:outline-accent ${selected ? "bg-accent-soft" : ""}`}
            >
              <input type="radio" name="measure" value={tab.measure} checked={selected} onChange={() => setMeasure(tab.measure)} className="sr-only" />
              <span className={`text-xs ${selected ? "font-semibold text-accent-ink" : "text-muted"}`}>{tab.label}</span>
              <span className="text-2xl font-semibold">
                {tab.value ?? "-"}
                {tab.value !== null && <span className={`text-sm font-medium ${selected ? "text-accent-ink" : "text-muted"}`}> {tab.unit}</span>}
              </span>
              {tab.note ? (
                <span className={`text-xs font-semibold ${tab.note.good ? "text-on-plan" : "text-off-plan"}`}>{tab.note.label}</span>
              ) : (
                tab.usual && <span className={`text-xs ${selected ? "text-accent-ink" : "text-muted"}`}>{tab.usual}</span>
              )}
            </label>
          );
        })}
      </fieldset>
      {/* Keyed by measure, so the moment being read doesn't carry over to another chart. */}
      {night && <NightChart key={`night-${measure}`} measure={measure} night={night} timeZone={timeZone} />}
      <NightHistory key={`history-${measure}`} measure={measure} trend={trend} />
    </>
  );
}
