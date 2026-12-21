import type { DayStatus } from "@/lib/week";

const WORDS: Partial<Record<DayStatus, { label: string; onPlan: boolean }>> = {
  done: { label: "On plan", onPlan: true },
  short: { label: "Short", onPlan: false },
  over: { label: "Over", onPlan: false },
  missed: { label: "Missed", onPlan: false },
  extra: { label: "Extra", onPlan: false },
};

/** How a day went against the plan, in a coloured word; nothing for a rest day or one still to come. */
export function StatusWord({ status }: { status: DayStatus }) {
  const word = WORDS[status];
  if (!word) return null;
  return <span className={`text-sm font-medium ${word.onPlan ? "text-on-plan" : "text-off-plan"}`}>{word.label}</span>;
}
