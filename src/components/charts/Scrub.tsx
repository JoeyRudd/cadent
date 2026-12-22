import type { ReactNode } from "react";

// The night charts' drawing space; the SVG scales to the page's width. The plot runs from the left edge to a
// gutter for the labels on the right.
export const W = 320;
export const PLOT = 268;

/** A chart's heading: its name, and on the right a value being read or a line about the whole. */
export function ChartHeading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-right text-sm text-muted">{children}</p>
    </div>
  );
}

/**
 * Makes the charts inside it readable at a point from 0 to `max`: drag a finger, hover a mouse, or use the
 * arrow keys (`step` at a time; Home/End for the ends, Escape to let go). `at` is undefined when nothing is
 * being read; the keys then start from `rest`.
 */
export function Scrub({
  label,
  text,
  max,
  step,
  at,
  rest,
  width = PLOT,
  onRead,
  children,
}: {
  label: string;
  /** The value at the point, in words, for screen readers. */
  text: string;
  max: number;
  step: number;
  at: number | undefined;
  rest: number;
  /** How much of the chart's width the readings take. */
  width?: number;
  onRead: (at: number | undefined) => void;
  children: ReactNode;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(0, v));
  const pick = (clientX: number, box: DOMRect) => onRead(clamp((((clientX - box.left) / box.width) * W * max) / width));
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={at ?? rest}
      aria-valuetext={text}
      className="cursor-crosshair touch-pan-y select-none rounded-button outline-offset-4 focus-visible:outline-2 focus-visible:outline-accent"
      onPointerDown={(e) => {
        // Keep the drag while the finger strays off the charts.
        e.currentTarget.setPointerCapture(e.pointerId);
        pick(e.clientX, e.currentTarget.getBoundingClientRect());
      }}
      onPointerMove={(e) => {
        // A mouse reads on hover; a finger or pen only while pressed.
        if (e.pointerType === "mouse" || e.buttons > 0) pick(e.clientX, e.currentTarget.getBoundingClientRect());
      }}
      // A finger's last point stays after lifting; a mouse leaving lets go.
      onPointerLeave={(e) => e.pointerType === "mouse" && onRead(undefined)}
      // Scrolling the page from here isn't reading a point.
      onPointerCancel={() => onRead(undefined)}
      onKeyDown={(e) => {
        if (e.key === "Escape") return onRead(undefined);
        const from = at ?? rest;
        const next = { ArrowRight: from + step, ArrowLeft: from - step, Home: 0, End: max }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        onRead(clamp(next));
      }}
    >
      {children}
    </div>
  );
}
