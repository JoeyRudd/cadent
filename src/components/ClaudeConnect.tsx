"use client";

import { useActionState, useState } from "react";

import { disconnectClaude } from "@/app/connect/actions";
import { PRIMARY_BUTTON, SECONDARY_BUTTON, TEXT_BUTTON } from "@/components/iconButton";
import { Connection, SheetRow } from "@/components/SheetRow";

/** Where claude.ai adds a custom connector. */
const CONNECTORS = "https://claude.ai/settings/connectors";

// Settings › Claude: whether the connector is on and connected, the two steps to connect it in Claude,
// and a way to sign Claude out.
export function ClaudeConnect({ mcpUrl, connected }: { mcpUrl?: string; connected: boolean }) {
  const [error, disconnectAction, disconnecting] = useActionState(disconnectClaude, undefined);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(mcpUrl!);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The URL is on screen to copy by hand.
    }
  }

  return (
    <SheetRow
      label="Claude"
      value={mcpUrl || connected ? <Connection connected={connected} /> : <span className="text-muted">Off</span>}
      title={mcpUrl && !connected ? "Connect Claude" : "Claude"}
    >
      <p className="text-sm text-muted">
        {!mcpUrl
          ? "Claude isn't turned on for this Cadent. Whoever hosts it can turn it on: the steps are in the home server guide."
          : connected
            ? "Claude can read your plan and runs, and move runs or change their distance."
            : "Use your own Claude plan to get run insights and change your plan."}
      </p>
      {mcpUrl && !connected && (
        <>
          <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm marker:text-muted">
            <li>Copy Cadent&apos;s address.</li>
            <li>In Claude, choose Add custom connector, name it Cadent and paste it.</li>
            <li>Press Connect, then Allow Claude on the page Cadent opens.</li>
          </ol>
          <div className="flex items-center gap-1 rounded-button bg-soft py-0.5 pr-1 pl-3.5">
            <p className="min-w-0 flex-1 py-2 text-sm break-all">{mcpUrl}</p>
            <button type="button" onClick={copy} aria-label={copied ? "Copied" : "Copy address"} className={TEXT_BUTTON}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <a
            href={CONNECTORS}
            target="_blank"
            rel="noopener noreferrer"
            className={`flex items-center justify-center ${PRIMARY_BUTTON}`}
          >
            Open Claude
          </a>
        </>
      )}
      {connected && (
        <form action={disconnectAction}>
          <button type="submit" disabled={disconnecting} className={`${SECONDARY_BUTTON} w-full`}>
            {disconnecting ? "Disconnecting…" : "Disconnect"}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-off-plan">
          {error}
        </p>
      )}
    </SheetRow>
  );
}
