import type { ReactNode } from "react";

import { FOCUS_RING } from "@/components/iconButton";

/**
 * A number between a less and a more button, which go to the next of `options` (in order). Tapping the number
 * opens all of them: a native select, so an iPhone shows its wheel. `value` needn't be one of them.
 */
export function Stepper({
  label,
  value,
  options,
  show,
  backup,
  less = "Less",
  more = "More",
  onPick,
}: {
  label: string;
  value: number;
  options: readonly number[];
  show: (value: number) => string;
  /** A second figure beside the number. */
  backup?: string;
  less?: string;
  more?: string;
  onPick: (value: number) => void;
}) {
  const below = options.findLast((option) => option < value);
  const above = options.find((option) => option > value);
  const all = options.includes(value) ? options : [...options, value].sort((a, b) => a - b);
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2 rounded-full bg-soft p-1">
      <StepButton label={less} disabled={below === undefined} onClick={() => onPick(below!)}>
        <path d="M5 12h14" />
      </StepButton>
      <div className="relative flex h-13 flex-1 items-center justify-center rounded-full has-focus-visible:outline-2 has-focus-visible:outline-accent">
        <p aria-hidden="true" className="flex items-baseline gap-2">
          <span className="text-2xl font-semibold tracking-tight">{show(value)}</span>
          {backup && <span className="text-sm text-muted">{backup}</span>}
        </p>
        <select aria-label={label} value={value} onChange={(e) => onPick(Number(e.target.value))} className="absolute inset-0 cursor-pointer text-base opacity-0">
          {all.map((option) => (
            <option key={option} value={option}>
              {show(option)}
            </option>
          ))}
        </select>
      </div>
      <StepButton label={more} disabled={above === undefined} onClick={() => onPick(above!)}>
        <path d="M12 5v14M5 12h14" />
      </StepButton>
    </div>
  );
}

/** A round button that takes a number one step down or up. */
export function StepButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`flex size-13 shrink-0 cursor-pointer items-center justify-center rounded-full bg-raised active:opacity-70 disabled:opacity-40 ${FOCUS_RING}`}
    >
      <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
        {children}
      </svg>
    </button>
  );
}
