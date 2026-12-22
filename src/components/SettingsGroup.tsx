import type { ReactNode } from "react";

/** One row of a settings group: its name, then its value or action at the right. */
export const SETTINGS_ROW = "flex min-h-13 w-full items-center gap-2 rounded-card px-3 py-2.5 text-left";

// A group of rows under its heading, straight on the page's sheet. The rows reach past the text on both
// sides, so their hover does too.
export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="-mx-3 mt-1">{children}</div>
    </section>
  );
}
