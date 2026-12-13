// The detail pages' building blocks: a coloured verdict banner on top, then a grid of figure tiles.

export type Tone = "on" | "off" | "plain";

const BANNERS: Record<Tone, { box: string; title: string }> = {
  on: { box: "bg-on-plan-soft", title: "text-on-plan" },
  off: { box: "bg-off-plan-soft", title: "text-off-plan" },
  plain: { box: "border border-line bg-surface", title: "text-ink" },
};

/** The page's verdict in a title and a sentence, coloured by how it went. */
export function Banner({ tone, title, body }: { tone: Tone; title: string; body: string }) {
  return (
    <section className={`flex flex-col gap-1 rounded-card px-4 py-3.5 ${BANNERS[tone].box}`}>
      <p className={`text-lg font-bold ${BANNERS[tone].title}`}>{title}</p>
      <p className="text-sm leading-snug text-ink">{body}</p>
    </section>
  );
}

/** One figure against what was planned or usual; a dash when Garmin has nothing for it. */
export function Tile({
  label,
  value,
  unit,
  plan,
  pill,
}: {
  label: string;
  value?: string;
  unit?: string;
  plan?: string;
  pill?: { label: string; onPlan: boolean } | false;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-card border border-line bg-surface p-3.5">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-2xl font-bold">
        {value ?? "-"}
        {unit && value !== undefined && <span className="text-sm font-medium text-muted"> {unit}</span>}
      </p>
      {plan && <p className="text-xs text-muted">{plan}</p>}
      {pill && (
        <p
          className={`self-start rounded-full px-2 py-0.5 text-xs font-semibold ${
            pill.onPlan ? "bg-on-plan-soft text-on-plan" : "bg-off-plan-soft text-off-plan"
          }`}
        >
          {pill.label}
        </p>
      )}
    </div>
  );
}
