"use client";

import { useId, useRef, type ReactNode, type Ref } from "react";

import { Chevron } from "@/components/Chevron";
import { ROW_LINK, TEXT_BUTTON } from "@/components/iconButton";
import { SETTINGS_ROW } from "@/components/SettingsGroup";

// A settings row that opens a sheet (a centred dialog on a wide screen) with its form or details.
// `ref` is the dialog, for closing it once a form is done.
export function SheetRow({
  label,
  value,
  title,
  ref,
  children,
}: {
  label: string;
  value?: ReactNode;
  title: string;
  ref?: Ref<HTMLDialogElement>;
  children: ReactNode;
}) {
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const sheet = () => row.current!.querySelector("dialog")!;

  return (
    <div ref={row}>
      <button type="button" aria-haspopup="dialog" onClick={() => sheet().showModal()} className={`cursor-pointer ${SETTINGS_ROW} ${ROW_LINK}`}>
        <span className="flex-1">{label}</span>
        {value}
        <Chevron />
      </button>
      <dialog
        ref={ref}
        aria-labelledby={id}
        // A tap on the backdrop is a tap on the dialog itself, outside its content: that closes it.
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="mx-auto mt-auto mb-0 w-full max-w-md rounded-t-card bg-surface text-ink transition duration-200 ease-out backdrop:bg-ink/40 motion-reduce:transition-none md:my-auto md:rounded-card starting:translate-y-8 starting:opacity-0"
      >
        <div className="flex flex-col gap-4 p-5 pb-8 md:pb-5">
          <div className="flex items-center justify-between">
            <h2 id={id} className="text-lg font-semibold">
              {title}
            </h2>
            <button type="button" onClick={() => sheet().close()} className={`-mr-3 ${TEXT_BUTTON}`}>
              Close
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </div>
  );
}

/** A service's state at the right of its SheetRow: what tapping does until it's connected. */
export function Connection({ connected }: { connected: boolean }) {
  return connected ? <span className="text-muted">Connected</span> : <span className="font-medium text-accent">Connect</span>;
}
