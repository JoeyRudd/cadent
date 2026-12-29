import type { ReactNode } from "react";

/** How something went: plainly good, gently off, or neither. */
export type Tone = "on" | "off" | "plain";

const TONES: Record<Tone, string> = { on: "text-on-plan", off: "text-off-plan", plain: "" };

type Props = {
  /** The one line that matters under the headline, coloured by `tone`. */
  line?: ReactNode;
  tone?: Tone;
  /** Quieter lines beneath it. */
  details?: ReactNode[];
  /** Buttons, or what else belongs above the sheet. */
  children?: ReactNode;
};

/** A page's one big number under what it's for: "Easy", "55 min about 8.0 km". */
export function HeroFigure({
  title,
  aside,
  value,
  unit,
  backup,
  ...rest
}: Props & { title: ReactNode; aside?: ReactNode; value: ReactNode; unit: ReactNode; backup?: string }) {
  return (
    <section className="flex flex-col gap-6">
      <div>
        <div className="flex items-baseline gap-2">
          <h1 className="text-lg font-semibold">{title}</h1>
          {aside}
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-6xl font-semibold tracking-tighter">{value}</span>
          <span className="text-xl font-medium">{unit}</span>
          {backup && <span className="ml-1.5 text-muted">{backup}</span>}
        </p>
      </div>
      <Below {...rest} />
    </section>
  );
}

/** The same for a page whose headline is words: "Last night", "Good to go". `tone` colours the words. */
export function HeroWords({ over, title, tone = "plain", ...rest }: Props & { over: ReactNode; title: ReactNode }) {
  return (
    <section className="flex flex-col gap-5">
      <div>
        <p className="text-lg font-semibold">{over}</p>
        <h1 className={`text-5xl font-semibold tracking-tight text-balance wrap-anywhere ${TONES[tone]}`}>{title}</h1>
      </div>
      <Below {...rest} />
    </section>
  );
}

function Below({ line, tone = "plain", details = [], children }: Props) {
  const shown = details.filter(Boolean);
  return (
    <>
      {(line || shown.length > 0) && (
        <div className="space-y-0.5">
          {line && <p className={`text-lg font-semibold ${TONES[tone]}`}>{line}</p>}
          {shown.map((detail, n) => (
            <p key={n} className="text-muted">
              {detail}
            </p>
          ))}
        </div>
      )}
      {children}
    </>
  );
}
