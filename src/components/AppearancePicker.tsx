"use client";

import { useSyncExternalStore } from "react";

import { Segmented } from "@/components/ChoicePicker";
import { currentTheme, setTheme, subscribeTheme, type Theme } from "@/lib/theme";

const OPTIONS: { value: Theme; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

// System, Light or Dark as one segmented control. Client-side only to read and save the choice.
export function AppearancePicker() {
  // The server can't see the saved choice, so it renders System and the browser corrects it.
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, () => "system" as const);
  return <Segmented legend="Appearance" name="appearance" options={OPTIONS} value={theme} onPick={setTheme} />;
}
