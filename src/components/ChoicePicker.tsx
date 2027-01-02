type Option<T> = { value: T; label: string };

const COLUMNS: Record<number, string> = { 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4", 5: "grid-flow-col auto-cols-auto" };

// A few choices as one segmented control, on two rows when there are more than five. Native radios, visually hidden: one tab stop and
// arrow keys for free. `className` sets the track: its background (bg-soft by default) and spacing.
export function Segmented<T extends string>({
  legend,
  name,
  options,
  value,
  onPick,
  disabled,
  className = "",
}: {
  legend: string;
  name: string;
  options: readonly Option<T>[];
  value: T | undefined;
  onPick: (value: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <fieldset disabled={disabled} className={`grid gap-1 bg-soft p-1 ${COLUMNS[options.length] ?? "grid-cols-4"} ${options.length > 5 ? "rounded-card" : "rounded-full"} ${className}`}>
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <label
            key={option.value}
            className={`flex h-11 cursor-pointer items-center justify-center rounded-full text-sm font-semibold has-focus-visible:outline-2 has-focus-visible:outline-accent ${
              selected ? "bg-action text-on-action" : "text-muted"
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
