import type { ReactNode } from "react";

/** What a safety rule has to say, in the one box the app uses: firm, so it isn't read past. */
export function SafetyNote({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-card bg-warning-soft px-4 py-3.5 text-sm font-medium text-warning">
      <svg
        aria-hidden="true"
        className="size-5 shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5.5M12 16.4v.1" />
      </svg>
      <div className="flex-1">{children}</div>
    </div>
  );
}

/** What saving a change came back with: why it couldn't be saved, or the rules' notes now that it is. */
export function SavedNotes({ result }: { result?: { error: string } | { warnings: string[] } }) {
  if (!result) return null;
  if ("error" in result) {
    return (
      <p role="alert" className="text-sm text-off-plan">
        {result.error}
      </p>
    );
  }
  return (
    <div role="status" className="space-y-2">
      {result.warnings.map((warning) => (
        <SafetyNote key={warning}>{warning}</SafetyNote>
      ))}
    </div>
  );
}
