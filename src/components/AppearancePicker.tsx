"use client";

import { useSyncExternalStore } from "react";

import { SelectRow } from "@/components/SelectRow";
import { currentTheme, setTheme, subscribeTheme, type Theme } from "@/lib/theme";

const OPTIONS: { value: Theme; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "dev", label: "Dev" },
];

// System, Light, Dark or Dev (the green dark mode) as a settings row. Client-side only to read and save the choice.
export function AppearancePicker() {
  // The server can't see the saved choice, so it renders System and the browser corrects it.
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, () => "system" as const);
  return <SelectRow label="Appearance" options={OPTIONS} value={theme} onPick={setTheme} />;
}
