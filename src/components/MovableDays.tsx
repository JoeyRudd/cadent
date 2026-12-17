"use client";

import { useRef, useState, useTransition, type PointerEvent, type ReactNode } from "react";

import type { MoveResult } from "@/lib/moves";

// How far a finger travels before a press on a grip counts as a drag rather than a tap.
const SLOP_PX = 6;
// Near the top or bottom of the screen a drag scrolls the page, this far per move.
const EDGE_PX = 96;
const SCROLL_PX = 12;

type Drag = { from: string; li: HTMLElement; startY: number; scrollY: number; moved: boolean; over?: HTMLElement };

/**
 * The Week page's days as a list where a run is dragged by its grip onto another day. `children` are the
 * <li data-date> rows; a run's grip is a link marked `data-drag` with its day, so a tap (or Enter) opens
 * the run's move picker, the way to move without dragging. Dropping on a day with a run swaps the two.
 * `disabled` turns dragging off, and its hint with it, while the days are being edited some other way.
 */
export function MovableDays({
  action,
  disabled,
  children,
}: {
  action: (from: string, to: string) => Promise<MoveResult>;
  disabled?: boolean;
  children: ReactNode;
}) {
  const list = useRef<HTMLOListElement>(null);
  const drag = useRef<Drag>(undefined);
  // A finished drag's click lands on the grip's link: swallow it so the page doesn't open the run.
  const dragged = useRef(false);
  const [result, setResult] = useState<MoveResult>();
  const [pending, start] = useTransition();

  function onPointerDown(e: PointerEvent) {
    const grip = (e.target as Element).closest<HTMLElement>("[data-drag]");
    const li = grip?.closest<HTMLElement>("li[data-date]");
    if (!grip || !li || pending || disabled || e.button !== 0) return;
    grip.setPointerCapture(e.pointerId);
    drag.current = { from: grip.dataset.drag!, li, startY: e.clientY, scrollY: window.scrollY, moved: false };
    dragged.current = false;
  }

  function onPointerMove(e: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.abs(e.clientY - d.startY) < SLOP_PX) return;
    if (!d.moved) {
      d.moved = true;
      d.li.dataset.dragging = "";
      navigator.vibrate?.(10);
    }
    if (e.clientY > window.innerHeight - EDGE_PX) window.scrollBy(0, SCROLL_PX);
    if (e.clientY < EDGE_PX) window.scrollBy(0, -SCROLL_PX);
    // Plus any scrolling since the drag began, so the row stays under the finger.
    d.li.style.transform = `translateY(${e.clientY - d.startY + window.scrollY - d.scrollY}px)`;
    // The day under the finger, found by position: the dragged row sits on top of it.
    const over = [...list.current!.querySelectorAll<HTMLElement>("li[data-date]")].find((li) => {
      if (li === d.li) return false;
      const box = li.getBoundingClientRect();
      return box.top <= e.clientY && e.clientY < box.bottom;
    });
    if (over === d.over) return;
    delete d.over?.dataset.drop;
    if (over) over.dataset.drop = "";
    d.over = over;
  }

  function end(drop: boolean) {
    const d = drag.current;
    drag.current = undefined;
    if (!d) return;
    delete d.li.dataset.dragging;
    d.li.style.transform = "";
    delete d.over?.dataset.drop;
    if (!d.moved) return;
    dragged.current = true;
    const to = d.over?.dataset.date;
    if (drop && to) start(async () => setResult(await action(d.from, to)));
  }

  return (
    <>
      {!disabled && <p className="text-sm text-muted">Drag a run by its grip to another day. Drop it on a run and the two swap.</p>}
      <ol
        ref={list}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => end(true)}
        onPointerCancel={() => end(false)}
        onClickCapture={(e) => {
          if (!dragged.current) return;
          dragged.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
        aria-busy={pending}
        className={`mt-2 divide-y divide-line rounded-card border border-line bg-surface transition-opacity ${pending ? "opacity-60" : ""}`}
      >
        {children}
      </ol>
      {result && "error" in result && (
        <p role="alert" className="mt-2 text-sm text-off-plan">
          {result.error}
        </p>
      )}
      {result && "warnings" in result && (
        <div role="status" className="mt-2 space-y-1">
          {result.warnings.map((warning) => (
            <p key={warning} className="text-sm text-warning">
              {warning}
            </p>
          ))}
        </div>
      )}
    </>
  );
}
