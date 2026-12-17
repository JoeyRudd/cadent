"use client";

import { useOptimistic, useTransition } from "react";

type Option<T> = { value: T; label: string };

const COLUMNS: Record<number, string> = { 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4" };

// Two to four choices as one segmented control. Native radios, visually hidden: one tab stop and
// arrow keys for free. `className` sets the track: its background (bg-bg by default) and spacing.
export function Segmented<T extends string>({
  legend,
  name,
  options,
  value,
  onPick,
  disabled,
  className = "bg-bg",
}: {
  legend: string;
  name: string;
  options: Option<T>[];
  value: T | undefined;
  onPick: (value: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <fieldset disabled={disabled} className={`grid gap-1 rounded-button p-1 ${COLUMNS[options.length]} ${className}`}>
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <label
            key={option.value}
            className={`flex h-11 cursor-pointer items-center justify-center rounded-button text-sm font-semibold has-focus-visible:outline-2 has-focus-visible:outline-accent ${
              selected ? "bg-accent text-on-accent" : "text-muted"
            }`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={selected}
              onChange={() => onPick(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        );
      })}
    </fieldset>
  );
}

// A Segmented control saved by a server action as soon as a choice is picked. `name` is the form field the action reads.
export function ChoicePicker<T extends string>({
  action,
  ...props
}: {
  legend: string;
  name: string;
  options: Option<T>[];
  value: T;
  action: (form: FormData) => Promise<void>;
}) {
  const [shown, show] = useOptimistic(props.value);
  const [, start] = useTransition();

  function pick(next: T) {
    const form = new FormData();
    form.set(props.name, next);
    start(async () => {
      show(next);
      await action(form);
    });
  }

  return <Segmented {...props} value={shown} onPick={pick} />;
}
