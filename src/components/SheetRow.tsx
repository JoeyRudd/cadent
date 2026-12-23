"use client";

import { useId, useRef, type ReactNode, type Ref } from "react";

import { Chevron } from "@/components/Chevron";
import { DIALOG, FOCUS_RING, RAISED_BUTTON, ROW_LINK, TEXT_BUTTON } from "@/components/iconButton";
import { SETTINGS_ROW } from "@/components/SettingsGroup";

// A settings row that opens a sheet (a centred dialog on a wide screen) with its form or details; with
// `button`, a button that opens one: raised, for the top of the page, or a plain accent word.
// `ref` is the dialog, for closing it once a form is done.
export function SheetRow({
  label,
  value,
  title,
  face,
  button,
  ref,
  children,
}: {
  label: string;
  value?: ReactNode;
  title: string;
  /** What the row shows, in place of the label and value. */
  face?: ReactNode;
  button?: boolean | "text";
  ref?: Ref<HTMLDialogElement>;
  children: ReactNode;
}) {
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const sheet = () => row.current!.querySelector("dialog")!;

  return (
    <div ref={row}>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => sheet().showModal()}
        className={`cursor-pointer ${button === "text" ? TEXT_BUTTON : button ? `w-full ${RAISED_BUTTON}` : `${SETTINGS_ROW} ${ROW_LINK}`}`}
      >
        {button ? (
          label
        ) : (
          (face ?? (
            <>
              <span className="flex-1 font-medium">{label}</span>
              {value}
              <Chevron />
            </>
          ))
        )}
      </button>
      <dialog
        ref={ref}
        aria-labelledby={id}
        // A tap on the backdrop is a tap on the dialog itself, outside its content: that closes it.
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className={DIALOG}
      >
        <div className="flex flex-col gap-5 px-6 pt-4 pb-8">
          <div className="flex items-center justify-between">
            <h2 id={id} className="text-lg font-semibold">
              {title}
            </h2>
            <button type="button" onClick={() => sheet().close()} className={`-mr-3 h-11 cursor-pointer rounded-full px-3 text-sm font-medium text-muted ${FOCUS_RING}`}>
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
