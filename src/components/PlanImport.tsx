"use client";

import { useState, useTransition } from "react";

import { importDraftFrom, instructionsFor, planText } from "@/app/plan/actions";
import { CopyButton } from "@/components/CopyButton";
import { FIELD, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/iconButton";
import { SheetRow } from "@/components/SheetRow";
import type { Sharing } from "@/lib/aiplan";
import { MAX_PLAN_CHARS } from "@/lib/planfile";

const SHARED: [keyof Sharing, string][] = [
  ["recentRuns", "Include my last 10 runs"],
  ["heartRate", "Include my heart rate"],
];

// Settings › Training plan: a plan from any AI, or a plan file. Copy the instructions into a chat, paste the answer
// back, and it opens as a draft. `draft` is the version of the one it would replace; `hasPlan` offers a copy of theirs.
export function PlanImport({ draft, hasPlan }: { draft?: string; hasPlan: boolean }) {
  const [sharing, setSharing] = useState<Sharing>({});
  const [source, setSource] = useState("");
  const [failed, setFailed] = useState<{ error: string; errors?: string[]; fix?: string }>();
  const [pending, start] = useTransition();

  async function load(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_PLAN_CHARS) return setFailed({ error: "That file is too big for a plan." });
    setFailed(undefined);
    setSource(await file.text());
  }

  return (
    <SheetRow label="Import a plan" title="Import a plan" button>
      <section className="flex flex-col gap-3">
        <h3 className="font-semibold">1. Ask any AI</h3>
        <p className="text-sm text-muted">
          Paste these instructions into ChatGPT, Claude, Gemini or another AI, then say what you want. They explain how Cadent reads a plan{hasPlan && ", and include your race and your plan from this week on"}.
        </p>
        {SHARED.map(([key, label]) => (
          <label key={key} className="flex min-h-11 cursor-pointer items-center gap-3">
            <input type="checkbox" checked={sharing[key] ?? false} onChange={(e) => setSharing({ ...sharing, [key]: e.target.checked })} className="size-5 accent-accent" />
            {label}
          </label>
        ))}
        <CopyButton label="Copy instructions" text={() => instructionsFor(sharing)} className={SECONDARY_BUTTON} />
      </section>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (source.length > MAX_PLAN_CHARS) return setFailed({ error: "That text is too long. Paste only the AI's last answer." });
          start(async () => setFailed(await importDraftFrom(draft, source)));
        }}
        className="flex flex-col gap-3"
      >
        <h3 className="font-semibold">2. Paste its answer</h3>
        <textarea
          aria-label="The AI's answer"
          required
          rows={5}
          spellCheck={false}
          value={source}
          onChange={(e) => setSource(e.target.value)}
          placeholder="The whole answer is fine"
          className={`${FIELD} min-h-32 py-3`}
        />
        <label className="flex flex-col gap-1.5 text-sm">
          Or choose a plan file
          <input
            type="file"
            accept="application/json,.json,.txt"
            onChange={(e) => load(e.target.files?.[0])}
            className={`${FIELD} w-full cursor-pointer py-2 text-sm text-muted file:mr-3 file:h-8 file:cursor-pointer file:rounded-full file:bg-accent-soft file:px-3.5 file:text-sm file:font-semibold file:text-accent-ink`}
          />
        </label>
        {failed && (
          <div role="alert" className="flex flex-col gap-3 text-sm text-off-plan">
            <ul className="space-y-1">
              {(failed.errors ?? [failed.error]).map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
            {failed.fix && <CopyButton label="Copy fix request for the AI" text={failed.fix} className={SECONDARY_BUTTON} />}
          </div>
        )}
        <p className="text-sm text-muted">{draft ? "This replaces the draft you have." : "It opens as a draft."} Your plan only changes when you choose Use this plan.</p>
        <button type="submit" disabled={pending} className={`cursor-pointer ${PRIMARY_BUTTON}`}>
          {pending ? "Checking…" : "Open as a draft"}
        </button>
      </form>

      {hasPlan && (
        <section className="flex flex-col gap-3">
          <h3 className="font-semibold">Keep a copy</h3>
          <p className="text-sm text-muted">Copies your plan as text, to save or share. Paste it above to bring it back.</p>
          <CopyButton label="Copy my plan" text={planText} className={SECONDARY_BUTTON} />
        </section>
      )}
    </SheetRow>
  );
}
