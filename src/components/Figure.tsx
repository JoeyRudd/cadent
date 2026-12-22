/** One figure with its unit over what it is; a dash when there's nothing for it. `plan` is what it was meant to be. */
export function Figure({
  value,
  unit,
  label,
  off,
  plan,
}: {
  value: string | number | null;
  unit: string;
  label: string;
  /** The label says something gently off plan. */
  off?: boolean;
  plan?: string;
}) {
  return (
    <div>
      <p className="whitespace-nowrap text-xl font-semibold">
        {value ?? "–"}
        {value !== null && <span className="text-sm font-medium text-muted"> {unit}</span>}
      </p>
      <p className={`text-xs ${off ? "font-medium text-off-plan" : "text-muted"}`}>{label}</p>
      {plan && <p className="text-xs text-muted">{plan}</p>}
    </div>
  );
}
