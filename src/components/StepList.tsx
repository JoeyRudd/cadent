"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { FOCUS_RING, ROW_LINK, TEXT_BUTTON } from "@/components/iconButton";
import { StepButton } from "@/components/Stepper";
import { amount, targets } from "@/components/WorkoutBlocks";
import { blockLabel, type Units } from "@/lib/format";
import type { Block } from "@/lib/plan";
import { isRepeat, moveStep, stepsIn, type StepPath } from "@/lib/stepedit";

const MOST_REPEATS = 30;

/** A workout's steps and repeats as rows: tap one to open it, drag its grip to move it within its own list. */
export function StepList({
  blocks,
  units,
  goalPace,
  onChange,
  onOpen,
  onOpenBetween,
  onAddTo,
}: {
  blocks: Block[];
  units: Units;
  goalPace?: number;
  onChange: (blocks: Block[]) => void;
  onOpen: (path: StepPath) => void;
  /** Opens the recovery between a repeat's rounds. */
  onOpenBetween: (block: number) => void;
  onAddTo: (block: number) => void;
}) {
  const row = (step: Block, path: StepPath) => <StepRow step={step} units={units} goalPace={goalPace} onOpen={() => onOpen(path)} />;
  return (
    <Movable label="Steps" onMove={(from, to) => onChange(moveStep(blocks, from, to))}>
      {blocks.map((block, i) => {
        if (!isRepeat(block)) return row(block, [i]);
        const { reps = 1, recovery_s, recovery_m } = block;
        const repeat = (by: number) => onChange(blocks.map((b, n) => (n === i ? { ...b, reps: reps + by } : b)));
        return (
          <div key={i} className="my-1 rounded-card bg-soft py-1 pl-3">
            <div className="flex items-center gap-1">
              <h3 className="flex-1 font-semibold">{reps === 1 ? "Once" : `Repeat ${reps} times`}</h3>
              <StepButton label="Fewer repeats" disabled={reps <= 1} onClick={() => repeat(-1)}>
                <path d="M5 12h14" />
              </StepButton>
              <StepButton label="More repeats" disabled={reps >= MOST_REPEATS} onClick={() => repeat(1)}>
                <path d="M12 5v14M5 12h14" />
              </StepButton>
              <Grip name="the repeat" />
            </div>
            <Movable label="Steps in the repeat" onMove={(from, to) => onChange(moveStep(blocks, from, to, i))}>
              {stepsIn(block).map((step, j) => row(step, [i, j]))}
            </Movable>
            {(recovery_s || recovery_m) && (
              <div className="pr-11">
                <StepButtonRow name="Recovery" detail="Between repeats" shown={amount({ label: "recovery", duration_s: recovery_s, distance_m: recovery_m }, units)} onOpen={() => onOpenBetween(i)} />
              </div>
            )}
            <button type="button" onClick={() => onAddTo(i)} className={`-ml-3 cursor-pointer ${TEXT_BUTTON}`}>
              + Add step to repeat
            </button>
          </div>
        );
      })}
    </Movable>
  );
}

function StepRow({ step, units, goalPace, onOpen }: { step: Block; units: Units; goalPace?: number; onOpen: () => void }) {
  const { name } = blockLabel(step);
  return (
    <div className="flex">
      <StepButtonRow name={name} detail={targets(step, units, goalPace) || "No target"} shown={step.lap_button ? "Lap button" : amount(step, units)} onOpen={onOpen} />
      <Grip name={name} />
    </div>
  );
}

function StepButtonRow({ name, detail, shown, onOpen }: { name: string; detail: string; shown: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={`flex min-h-14 w-full min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 rounded-card text-left ${ROW_LINK}`}>
      <span>
        <span className="block font-semibold">{name}</span>
        <span className="block text-sm text-muted">{detail}</span>
      </span>
      <span className="shrink-0">{shown}</span>
    </button>
  );
}

/** A row's drag handle. With the keyboard, the up and down arrows move it. */
function Grip({ name }: { name: string }) {
  return (
    <button
      type="button"
      data-grip
      aria-label={`Move ${name}. Use the up and down arrow keys`}
      className={`flex w-11 shrink-0 cursor-grab touch-none items-center justify-center self-stretch rounded-card text-quiet active:cursor-grabbing ${FOCUS_RING}`}
    >
      <GripDots />
    </button>
  );
}

/** The six dots that say a row can be dragged. */
export function GripDots() {
  return (
    <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="currentColor">
      <circle cx="9" cy="6" r="1.6" />
      <circle cx="15" cy="6" r="1.6" />
      <circle cx="9" cy="12" r="1.6" />
      <circle cx="15" cy="12" r="1.6" />
      <circle cx="9" cy="18" r="1.6" />
      <circle cx="15" cy="18" r="1.6" />
    </svg>
  );
}

/** A list whose rows change places as one is dragged past the next by its grip. Lists can be nested: a grip moves its own row only. */
function Movable({ label, onMove, children }: { label: string; onMove: (from: number, to: number) => void; children: ReactNode[] }) {
  const list = useRef<HTMLOListElement>(null);
  const [dragged, setDragged] = useState<number>();

  /** The place of the row whose grip this is, if it's one of this list's own. */
  function placeOf(target: EventTarget): number | undefined {
    const grip = (target as Element).closest("[data-grip]");
    const li = grip?.closest("li");
    return li && li.parentElement === list.current ? [...list.current!.children].indexOf(li) : undefined;
  }

  function onPointerDown(e: PointerEvent) {
    const at = placeOf(e.target);
    if (at === undefined || e.button !== 0) return;
    list.current!.setPointerCapture(e.pointerId);
    setDragged(at);
  }

  function onPointerMove(e: PointerEvent) {
    if (dragged === undefined) return;
    const rows = [...list.current!.children].map((li) => li.getBoundingClientRect());
    const { height } = rows[dragged];
    // Only once the dragged row would be under the finger in its new place, so rows of different heights don't flicker.
    const to =
      rows[dragged + 1] && e.clientY > rows[dragged + 1].bottom - height ? dragged + 1 : rows[dragged - 1] && e.clientY < rows[dragged - 1].top + height ? dragged - 1 : undefined;
    if (to === undefined) return;
    // At once: the next move measures the rows where they are now.
    flushSync(() => {
      onMove(dragged, to);
      setDragged(to);
    });
  }

  function onKeyDown(e: KeyboardEvent) {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    const at = by && placeOf(e.target);
    if (!by || at === undefined) return;
    e.preventDefault();
    const to = at + by;
    if (to < 0 || to >= children.length) return;
    flushSync(() => onMove(at, to));
    const grips = list.current!.children[to].querySelectorAll<HTMLElement>("[data-grip]");
    grips[0].focus();
  }

  return (
    <ol
      ref={list}
      aria-label={label}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => setDragged(undefined)}
      onPointerCancel={() => setDragged(undefined)}
      onKeyDown={onKeyDown}
    >
      {children.map((child, n) => (
        <li key={n} className={n === dragged ? "rounded-card bg-surface shadow-lg ring-2 ring-accent" : ""}>
          {child}
        </li>
      ))}
    </ol>
  );
}
