"use client";

import { useImperativeHandle, useRef, type ReactNode, type Ref } from "react";

import { BottomSheet, type SheetHandle } from "@/components/BottomSheet";
import { Chevron } from "@/components/Chevron";
import { RAISED_BUTTON, ROW_LINK, TEXT_BUTTON } from "@/components/iconButton";
import { SETTINGS_ROW } from "@/components/SettingsGroup";

// A settings row that opens a BottomSheet with its form or details; with
// `button`, a button that opens one: raised, for the top of the page, or a plain accent word.
// `ref` is the sheet, for closing it once a form is done.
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
  ref?: Ref<SheetHandle>;
  children: ReactNode;
}) {
  const sheet = useRef<SheetHandle>(null);
  useImperativeHandle(ref, () => sheet.current!);

  return (
    <div>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={(e) => sheet.current?.open(e.currentTarget)}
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
      <BottomSheet ref={sheet} title={title}>
        {children}
      </BottomSheet>
    </div>
  );
}

/** A service's state at the right of its SheetRow: what tapping does until it's connected. */
export function Connection({ connected }: { connected: boolean }) {
  return connected ? <span className="text-muted">Connected</span> : <span className="font-medium text-accent">Connect</span>;
}
