// The detail pages' building blocks: the verdict in words on top, then a grid of figure tiles.

export type Tone = "on" | "off" | "plain";

const TITLES: Record<Tone, string> = {
  on: "text-on-plan",
  off: "text-off-plan",
  plain: "text-ink",
};

/** The page's verdict in a title and a sentence, straight on the page; the title is coloured by how it went. */
export function Verdict({ tone, title, body }: { tone: Tone; title: string; body: string }) {
  return (
    <section className="flex flex-col gap-0.5 px-1">
      <p className={`text-lg font-semibold ${TITLES[tone]}`}>{title}</p>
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
  note,
}: {
  label: string;
  value?: string;
  unit?: string;
  plan?: string;
  note?: { label: string; onPlan: boolean } | false;
}) {
  return (
    <div className="flex flex-col gap-1 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-2xl font-semibold">
        {value ?? "-"}
        {unit && value !== undefined && <span className="text-sm font-medium text-muted"> {unit}</span>}
      </p>
      {plan && <p className="text-xs text-muted">{plan}</p>}
      {note && (
        <p className={`text-xs font-semibold ${note.onPlan ? "text-on-plan" : "text-off-plan"}`}>{note.label}</p>
      )}
    </div>
  );
}
