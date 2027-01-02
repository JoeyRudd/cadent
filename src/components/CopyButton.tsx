"use client";

import { useState } from "react";

/** A button that copies `text`, or what it comes back with from the server, and says so for a moment. */
export function CopyButton({ label, text, className }: { label: string; text: string | (() => Promise<string>); className: string }) {
  const [said, setSaid] = useState<string>();

  async function copy() {
    try {
      if (typeof text === "string") await navigator.clipboard.writeText(text);
      // Safari only copies during the tap itself, so it's handed the promise rather than the text.
      else await navigator.clipboard.write([new ClipboardItem({ "text/plain": text().then((t) => new Blob([t], { type: "text/plain" })) })]);
      setSaid("Copied");
    } catch {
      setSaid("Couldn't copy. Try again.");
    }
    setTimeout(() => setSaid(undefined), 2500);
  }

  return (
    <button type="button" onClick={copy} className={`cursor-pointer ${className}`}>
      <span aria-live="polite">{said ?? label}</span>
    </button>
  );
}
