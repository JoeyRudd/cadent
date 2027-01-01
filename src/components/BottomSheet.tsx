"use client";

import { useId, useImperativeHandle, useLayoutEffect, useRef, type PointerEvent, type ReactNode, type Ref } from "react";

import { FOCUS_RING } from "@/components/iconButton";

/** What a sheet's `ref` can do. `open` takes the button that opened it, which gets the focus back once it closes. */
export type SheetHandle = { open: (opener?: HTMLElement | null) => void; close: () => void };

// How far a finger travels before a press on the sheet's top counts as a drag rather than a tap.
const SLOP_PX = 6;
// Let go past this share of the sheet's height, or moving down faster than this, and it closes.
const CLOSE_SHARE = 0.3;
const FLICK_PX_PER_MS = 0.5;

type Drag = { startY: number; y: number; time: number; speed: number; moved: boolean };

// Up from the bottom on a phone, centred on a wide screen. `data-closing` is the way out: `close` sets it, then
// closes the dialog once that has played.
const PANEL =
  "mx-auto mt-auto mb-0 w-full max-w-md flex-col overflow-hidden rounded-t-sheet bg-dialog text-ink transition duration-300 ease-out open:flex md:my-auto md:rounded-sheet " +
  "starting:translate-y-full data-closing:translate-y-full data-closing:duration-200 md:starting:translate-y-8 md:starting:opacity-0 md:data-closing:translate-y-8 md:data-closing:opacity-0 " +
  "backdrop:bg-black/50 backdrop:transition-colors backdrop:duration-300 starting:backdrop:bg-transparent data-closing:backdrop:bg-transparent data-closing:backdrop:duration-200 " +
  "motion-reduce:transition-none motion-reduce:backdrop:transition-none";

/**
 * A panel over the page with `title` and a close button on its top, which also drags down to close it. Escape and
 * a tap on the backdrop close it too. What's inside scrolls on its own, without dragging the sheet. `onClosed`
 * runs once it's out of sight, to start a form afresh.
 */
export function BottomSheet({
  ref,
  title,
  closeLabel = "Close",
  onClosed,
  children,
}: {
  ref: Ref<SheetHandle>;
  title: string;
  closeLabel?: string;
  onClosed?: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<Drag>(undefined);

  function open(opener?: HTMLElement | null) {
    const panel = dialog.current!;
    delete panel.dataset.closing;
    if (panel.open) return;
    // A dialog hands the focus back to what had it, and Safari doesn't focus a button that's tapped.
    opener?.focus({ preventScroll: true });
    panel.showModal();
  }

  async function close() {
    const panel = dialog.current;
    if (!panel?.open || panel.dataset.closing !== undefined) return;
    letGo();
    panel.dataset.closing = "";
    await Promise.allSettled(panel.getAnimations().map((animation) => animation.finished));
    // Unless it was opened again on its way out.
    if (panel.dataset.closing !== undefined) panel.close();
  }

  useImperativeHandle(ref, () => ({ open, close }));

  // Leaving the page with the sheet open hides the page rather than removing it, and an open modal would go on
  // blocking taps on the page that's shown.
  useLayoutEffect(() => {
    const panel = dialog.current!;
    return () => panel.close();
  }, []);

  /** Ends a drag: the sheet goes from where the finger left it to where its classes put it. */
  function letGo() {
    drag.current = undefined;
    dialog.current!.style.translate = "";
    dialog.current!.style.transition = "";
  }

  function onPointerDown(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    drag.current = { startY: e.clientY, y: e.clientY, time: e.timeStamp, speed: 0, moved: false };
  }

  function onPointerMove(e: PointerEvent) {
    const d = drag.current;
    if (!d || !e.isPrimary) return;
    if (!d.moved) {
      if (Math.abs(e.clientY - d.startY) < SLOP_PX) return;
      d.moved = true;
      // From here the close button doesn't get the click, so a drag that starts on it is only a drag.
      e.currentTarget.setPointerCapture(e.pointerId);
      dialog.current!.style.transition = "none";
    }
    if (e.timeStamp > d.time) d.speed = (e.clientY - d.y) / (e.timeStamp - d.time);
    d.y = e.clientY;
    d.time = e.timeStamp;
    dialog.current!.style.translate = `0 ${Math.max(0, e.clientY - d.startY)}px`;
  }

  function onPointerUp(e: PointerEvent) {
    const d = drag.current;
    if (!d || !e.isPrimary) return;
    // A finger that stopped before lifting wasn't flicking.
    const flicked = d.speed > FLICK_PX_PER_MS && e.timeStamp - d.time < 100;
    if (d.moved && (flicked || d.y - d.startY > dialog.current!.offsetHeight * CLOSE_SHARE)) close();
    else letGo();
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      // A tap on the backdrop is a tap on the dialog itself, outside its content: that closes it.
      onClick={(e) => e.target === e.currentTarget && close()}
      // Escape. A file field inside sends its own cancel, which isn't for the sheet.
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        close();
      }}
      onClose={(e) => {
        if (e.target !== e.currentTarget) return;
        delete e.currentTarget.dataset.closing;
        onClosed?.();
      }}
      className={PANEL}
    >
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={letGo}
        className="shrink-0 cursor-grab touch-none px-6 pt-2.5 pb-3 select-none active:cursor-grabbing"
      >
        <span aria-hidden="true" className="mx-auto mb-1 block h-1 w-9 rounded-full bg-quiet" />
        <div className="flex items-center justify-between">
          <h2 id={id} className="text-lg font-semibold">
            {title}
          </h2>
          <button type="button" onClick={close} className={`-mr-3 h-11 cursor-pointer rounded-full px-3 text-sm font-medium text-muted ${FOCUS_RING}`}>
            {closeLabel}
          </button>
        </div>
      </div>
      <div className="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain px-6 pt-2 pb-8">{children}</div>
    </dialog>
  );
}
