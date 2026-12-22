"use client";

import { useOptimistic, useTransition } from "react";

import { SETTINGS_ROW } from "@/components/SettingsGroup";

export type Option<T extends string> = { value: T; label: string; group?: string };

// A settings row whose value is picked from the device's own menu. The select covers the row, unseen,
// so all of it is the target; the value beneath is what shows.
export function SelectRow<T extends string>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: Option<T>[];
  value: T;
  onPick: (value: T) => void;
}) {
  const groups = Map.groupBy(options, (option) => option.group);
  return (
    <label
      className={`relative ${SETTINGS_ROW} hover:bg-bg has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-accent`}
    >
      <span className="flex-1 font-medium">{label}</span>
      <span aria-hidden="true" className="truncate text-muted">
        {options.find((option) => option.value === value)?.label}
      </span>
      <svg
        aria-hidden="true"
        className="size-4 shrink-0 text-muted"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8 10l4-4 4 4M8 14l4 4 4-4" />
      </svg>
      <select
        value={value}
        onChange={(event) => onPick(event.target.value as T)}
        className="absolute inset-y-0 right-0 w-full cursor-pointer text-base opacity-0 md:w-1/2"
      >
        {[...groups].map(([group, members]) => {
          const items = members.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ));
          return group ? (
            <optgroup key={group} label={group}>
              {items}
            </optgroup>
          ) : (
            items
          );
        })}
      </select>
    </label>
  );
}

// A SelectRow saved by a server action as soon as a choice is picked. `name` is the form field the action reads.
export function SavedSelectRow<T extends string>({
  name,
  action,
  ...props
}: {
  label: string;
  name: string;
  options: Option<T>[];
  value: T;
  action: (form: FormData) => Promise<void>;
}) {
  const [shown, show] = useOptimistic(props.value);
  const [, start] = useTransition();

  function pick(next: T) {
    const form = new FormData();
    form.set(name, next);
    start(async () => {
      show(next);
      await action(form);
    });
  }

  return <SelectRow {...props} value={shown} onPick={pick} />;
}
