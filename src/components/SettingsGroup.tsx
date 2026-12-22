import type { ReactNode } from "react";

/** One row of a settings group: its name, then its value or action at the right. */
export const SETTINGS_ROW = "flex min-h-13 w-full items-center gap-2 px-4 py-2.5 text-left";

// A group of rows on one surface, under its heading (beside it, on a wide screen).
export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-7 md:mt-10 md:grid md:grid-cols-3 md:gap-8">
      <h2 className="px-4 text-sm font-medium text-muted md:px-0 md:pt-3.5 md:text-base md:text-ink">{title}</h2>
      <div className="mt-2 divide-y divide-line overflow-hidden rounded-card bg-surface md:col-span-2 md:mt-0">{children}</div>
    </section>
  );
}

/** What a group is about (the plan, the account): its name over one line of detail. */
export function SettingsSummary({ name, detail, children }: { name: string; detail: string; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 p-4">
      <div className="min-w-0 flex-1 wrap-anywhere">
        <p className="font-semibold">{name}</p>
        <p className="mt-0.5 text-sm text-muted">{detail}</p>
      </div>
      {children}
    </div>
  );
}
