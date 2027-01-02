"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";

import type { SaveResult } from "@/app/run/[date]/actions";
import { BottomSheet, type SheetHandle } from "@/components/BottomSheet";
import { Segmented } from "@/components/ChoicePicker";
import { HeroFigure } from "@/components/Hero";
import { FOCUS_RING, PRIMARY_BUTTON, ROW_LINK, SECONDARY_BUTTON, TEXT_BUTTON } from "@/components/iconButton";
import { Sheet, Top } from "@/components/Page";
import { SafetyNote, SavedNotes } from "@/components/SafetyNote";
import { StepList } from "@/components/StepList";
import { StepSheet } from "@/components/StepSheet";
import { Stepper } from "@/components/Stepper";
import { blockLabel, dayOfMonth, dist, distance, extraLabel, METRES, runTime, runTypeLabel, shortDate, shortDayLabel, target, weekday, type Prefs } from "@/lib/format";
import type { EditScope, RunEdit } from "@/lib/editworkout";
import type { MoveDay } from "@/lib/moves";
import { cameFrom } from "@/lib/navigation";
import type { Block, RunType } from "@/lib/plan";
import type { Workout } from "@/lib/planfile";
import { keepSaved } from "@/lib/savedrun";
import { addStep, asSteps, NEW_REPEAT, NEW_STEP, plainPace, putStep, sameKey, stepAt, unrolled, withBlocks, without, type StepPath } from "@/lib/stepedit";
import { stepKind, stepTotals, totalled, type Paces } from "@/lib/steps";

/** A day the run could go to: what's on it now in short ("70", "Race"), and what the safety rules would say about moving there. */
export type EditDay = MoveDay & { figure?: string; warnings: string[] };

/** What a run's type can be changed to, and what each is for. */
const TYPES: [RunType, string][] = [
  ["easy", "Comfortable, you can chat"],
  ["long", "Your longest run of the week"],
  ["tempo", "Steady and hard"],
  ["intervals", "Fast parts with breaks"],
  ["recovery", "Very easy, after a hard day"],
  ["shakeout", "Short and light, before a race"],
];

// The length wheel: every 5 minutes, or every half a km or mile.
const LENGTHS_S = Array.from({ length: 59 }, (_, n) => (n + 2) * 300);
const HALVES = Array.from({ length: 99 }, (_, n) => (n + 2) / 2);
/** How long after the last change before the safety rules are asked about it. */
const CHECK_MS = 400;

type Props = {
  date: string;
  /** The run as it is now. For a day without one, what a new run there can start from. */
  from: { workout: Workout } | { shapes: { label: string; workout: Workout }[] };
  paces: Paces;
  prefs: Prefs;
  /** Where Back goes: the run's page, or the week a new run is being added to. */
  back: string;
  /** What the run's page is opened with: "?from=week" or nothing. */
  query: string;
  /** Only its day can change: a skipped run. */
  onlyMoves?: boolean;
  /** A finished run and the race keep their type. */
  keepsType?: boolean;
  /** The days of the later runs of its type. */
  later?: string[];
  /** Where it can go. Undefined for a run that stays on its day. */
  move?: {
    /** Whole weeks, Monday to Sunday. */
    days: EditDay[];
    current: string;
    today: string;
    /** The plan's day, once the run has moved. */
    plannedOn?: string;
  };
  check: (workout: Workout, scope: EditScope) => Promise<{ error: string } | { warnings: string[] }>;
  save: (edit: RunEdit) => Promise<SaveResult>;
  add: (workout: Workout) => Promise<SaveResult>;
  /** Puts it back to the plan's. Undefined when it's as the plan has it. */
  reset?: () => Promise<SaveResult>;
  /** Deletes the run and leaves its page, with what the safety rules would then say. Undefined for a run that has to stay. */
  remove?: { action: () => Promise<{ error: string }>; warnings: string[] };
};

/** What the step sheet is open on: a step, or the recovery between a repeat's rounds. */
type Open = { path: StepPath; between?: boolean };

// The run editor: a run's type, its length or steps, and its day, saved together. The same page adds a new run.
export function RunEditor(props: Props) {
  // A page that's left is hidden, not removed: start afresh, so edits given up on aren't saved with the next ones.
  const [round, setRound] = useState(0);
  useLayoutEffect(() => () => setRound((n) => n + 1), []);
  return <Editor key={round} {...props} />;
}

function Editor({ date, from, paces, prefs, back, query, onlyMoves, keepsType, later = [], move, check, save, add, reset, remove }: Props) {
  const router = useRouter();
  const isNew = "shapes" in from;
  const [shape, setShape] = useState(0);
  const start = isNew ? from.shapes[shape].workout : from.workout;
  const [workout, setWorkout] = useState(start);
  // Whether a plain run's length is set by time; it starts as the runner reads it.
  const [byTime, setByTime] = useState(start.duration_s !== undefined && prefs.measure === "time");
  const [scope, setScope] = useState<EditScope>("one");
  const [to, setTo] = useState(move?.current);
  const [open, setOpen] = useState<Open>();
  const [checked, setChecked] = useState<{ error: string } | { warnings: string[] }>();
  const [failed, setFailed] = useState<{ error: string }>();
  const [pending, startSaving] = useTransition();
  const typeSheet = useRef<SheetHandle>(null);
  const moveSheet = useRef<SheetHandle>(null);
  const stepSheet = useRef<SheetHandle>(null);
  // Left until the step sheet is out of sight, so it doesn't change to another step on its way.
  const onStepClosed = useRef<() => void>(undefined);

  const changed = sameKey(workout) !== sameKey(start);
  const moved = !!move && to !== move.current;
  const { blocks } = workout;
  const { units } = prefs;

  // The Week page's grip comes here to move the run.
  useEffect(() => {
    if (window.location.hash === "#move") moveSheet.current?.open();
  }, []);

  // The safety rules' notes on the run as it stands, a moment after each change.
  const asked = changed && !isNew ? sameKey([workout, scope]) : undefined;
  const latest = useRef({ check, workout, scope });
  useEffect(() => void (latest.current = { check, workout, scope }));
  useEffect(() => {
    if (!asked) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const result = await latest.current.check(latest.current.workout, latest.current.scope);
      if (!stale) setChecked(result);
    }, CHECK_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [asked]);
  const found = asked ? checked : undefined;
  const refused = found && "error" in found ? found.error : undefined;
  const day = moved ? move.days.find((d) => d.date === to) : undefined;
  const notes = [...new Set([...(found && "warnings" in found ? found.warnings : []), ...(day?.warnings ?? [])])];

  function change(next: Workout) {
    setWorkout(next);
    setFailed(undefined);
  }
  const setBlocks = (next: Block[]) => change(withBlocks(workout, next, start, paces));

  function pickShape(n: number) {
    if (!isNew) return;
    const next = from.shapes[n].workout;
    setShape(n);
    change(next);
    setByTime(next.duration_s !== undefined && prefs.measure === "time");
  }

  /** Opens the step sheet on a step just added, or one tapped. */
  function openStep(next: Open) {
    setOpen(next);
    stepSheet.current?.open();
  }

  function addTo(inside?: number) {
    const added = addStep(blocks ?? asSteps(workout), NEW_STEP, inside);
    setBlocks(added.blocks);
    openStep({ path: added.path });
  }

  /** Saves with `action`, then goes back to the run, which says so and offers to undo it. */
  function finish(message: string, action: () => Promise<SaveResult>, undo = true) {
    startSaving(async () => {
      const result = await action();
      if ("error" in result) return setFailed(result);
      // Only what wasn't on this page already.
      keepSaved({ date: result.day, message, warnings: result.warnings.filter((w) => !notes.includes(w)), undo });
      const page = `/run/${result.day}${query}`;
      if (cameFrom(page)) router.back();
      else router.replace(page);
    });
  }

  function onSave() {
    if (isNew) return finish("Run added", () => add(workout), false);
    const all = scope === "later" && changed;
    finish(all ? `${later.length + 1} runs changed` : moved && !changed ? "Run moved" : "Run saved", () =>
      save({ workout: changed ? workout : undefined, scope: changed ? scope : "one", to: moved ? to : undefined }),
    );
  }

  // As planned until it's changed: a plan rounds its totals, so adding up its steps can differ a little.
  const shown = changed ? totalled(workout, paces) : workout;
  const figure = target({ ...shown, date, kind: "run" }, prefs);
  const backup = figure.backup ?? (blocks ? `about ${runTime(stepTotals(blocks, paces).duration_s)}` : undefined);
  const step = open && (open.between ? between(blocks?.[open.path[0]]) : stepAt(blocks ?? [], open.path));
  const days = move && <Days {...move} to={to!} figure={figure.value} onPick={setTo} />;

  return (
    <>
      <Top
        narrow
        back={{ href: back, label: "Back" }}
        title={isNew ? "Add run" : onlyMoves ? "Move run" : "Edit run"}
        aside={
          move && !onlyMoves ? (
            <button type="button" aria-label={`Day: ${shortDayLabel(to!)}. Change`} onClick={(e) => moveSheet.current?.open(e.currentTarget)} className={`-mr-3 cursor-pointer ${TEXT_BUTTON}`}>
              {shortDayLabel(to!)}
            </button>
          ) : (
            shortDayLabel(date)
          )
        }
      >
        <HeroFigure
          title={
            keepsType || onlyMoves ? (
              runTypeLabel(workout.type)
            ) : (
              <button
                type="button"
                aria-label={`Type: ${runTypeLabel(workout.type)}. Change`}
                onClick={(e) => typeSheet.current?.open(e.currentTarget)}
                className={`-mx-3 gap-1 cursor-pointer ${TEXT_BUTTON}`}
              >
                {runTypeLabel(workout.type)}
                <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
            )
          }
          {...figure}
          backup={backup}
        >
          {blocks && <Effort blocks={blocks} paces={paces} />}
        </HeroFigure>
      </Top>

      <Sheet narrow>
        {isNew && (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">Start from</h2>
            <Segmented legend="Start from" name="shape" options={from.shapes.map((s, n) => ({ value: String(n), label: s.label }))} value={String(shape)} onPick={(n) => pickShape(Number(n))} />
          </section>
        )}

        {onlyMoves ? (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">Day</h2>
            <MoveWords move={move} to={to} />
            {days}
          </section>
        ) : (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">{blocks ? "Steps" : "Length"}</h2>
            {blocks ? (
              <StepList
                blocks={blocks}
                units={units}
                goalPace={paces.goal}
                onChange={setBlocks}
                onOpen={(path) => openStep({ path })}
                onOpenBetween={(i) => openStep({ path: [i], between: true })}
                onAddTo={addTo}
              />
            ) : (
              <PlainLength workout={workout} start={start} paces={paces} prefs={prefs} byTime={byTime} setByTime={setByTime} onChange={change} />
            )}
            {workout.extras?.map((extra, n) => (
              <p key={n} className="text-sm text-muted">
                Then {extraLabel(extra).toLowerCase()}
              </p>
            ))}
            <div className="-mx-3 flex gap-2">
              <button type="button" onClick={() => addTo()} className={`cursor-pointer ${TEXT_BUTTON}`}>
                + Add step
              </button>
              <button type="button" onClick={() => setBlocks(addStep(blocks ?? asSteps(workout), NEW_REPEAT).blocks)} className={`cursor-pointer ${TEXT_BUTTON}`}>
                + Add repeat
              </button>
            </div>
          </section>
        )}

        {(refused || failed || notes.length > 0) && (
          <div role="status" className="space-y-2">
            {(failed ? [failed.error] : [refused, ...notes]).map((note) => note && <SafetyNote key={note}>{note}</SafetyNote>)}
          </div>
        )}

        {changed && !isNew && later.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">Change</h2>
            <Segmented<EditScope>
              legend="Which runs to change"
              name="scope"
              options={[
                { value: "one", label: "Just this run" },
                { value: "later", label: `This and ${later.length} later` },
              ]}
              value={scope}
              onPick={setScope}
            />
            {scope === "later" && (
              <p className="text-sm text-muted">
                Also changes every later {runTypeLabel(start.type).toLowerCase()}, up to {shortDate(later.at(-1)!)}.
              </p>
            )}
          </section>
        )}

        {(reset || remove) && (
          <div className="flex flex-wrap gap-2.5">
            {reset && (
              <button type="button" disabled={pending} onClick={() => finish("Back to the plan", reset)} className={`flex-1 cursor-pointer ${SECONDARY_BUTTON}`}>
                Reset to plan
              </button>
            )}
            {remove && <DeleteRun {...remove} />}
          </div>
        )}
      </Sheet>

      <div className="sticky bottom-tabbar z-10 bg-surface">
        <div className="mx-auto flex w-full max-w-md px-6 py-3 md:max-w-xl">
          <button type="button" disabled={pending || !!refused || (!isNew && !changed && !moved)} onClick={onSave} className={`flex-1 cursor-pointer ${PRIMARY_BUTTON}`}>
            {pending ? "Saving…" : isNew ? "Add run" : onlyMoves ? "Move run" : "Save run"}
          </button>
        </div>
      </div>

      <BottomSheet ref={typeSheet} title="Type of run">
        <ul className="-mx-3">
          {TYPES.map(([type, about]) => (
            <li key={type}>
              <button
                type="button"
                aria-pressed={type === workout.type}
                onClick={() => {
                  change({ ...workout, type });
                  typeSheet.current?.close();
                }}
                className={`flex min-h-14 w-full cursor-pointer items-center justify-between rounded-card px-3 py-2 text-left ${type === workout.type ? `bg-accent-soft ${FOCUS_RING}` : ROW_LINK}`}
              >
                <span>
                  <span className="block font-semibold">{runTypeLabel(type)}</span>
                  <span className="block text-sm text-muted">{about}</span>
                </span>
                {type === workout.type && (
                  <svg aria-hidden="true" className="size-5 shrink-0 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                )}
              </button>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted">The length and steps stay as they are.</p>
      </BottomSheet>

      <BottomSheet ref={moveSheet} title="Move run" closeLabel="Done">
        <MoveWords move={move} to={to} />
        {days}
      </BottomSheet>

      <BottomSheet
        ref={stepSheet}
        title={open?.between ? "Recovery between repeats" : step ? blockLabel(step).name : "Step"}
        onClosed={() => {
          setOpen(undefined);
          onStepClosed.current?.();
          onStepClosed.current = undefined;
        }}
      >
        {step && blocks && (
          <StepSheet
            step={step}
            between={open.between}
            paces={paces}
            units={units}
            onChange={(next) => setBlocks(open.between ? withBetween(blocks, open.path[0], next) : putStep(blocks, open.path, next))}
            onDuplicate={
              open.between
                ? undefined
                : () => {
                    onStepClosed.current = () => setBlocks(putStep(blocks, open.path, step, step));
                    stepSheet.current?.close();
                  }
            }
            onDelete={() => {
              onStepClosed.current = () => setBlocks(open.between ? withBetween(blocks, open.path[0]) : putStep(blocks, open.path));
              stepSheet.current?.close();
            }}
            onDone={() => stepSheet.current?.close()}
          />
        )}
      </BottomSheet>
    </>
  );
}

/** The recovery between a repeat's rounds, as a step. */
function between(block?: Block): Block | undefined {
  return block && { label: "recovery", ...(block.recovery_m === undefined ? { duration_s: block.recovery_s } : { distance_m: block.recovery_m }) };
}

/** `blocks` with the recovery between the rounds of the repeat at `i` set to `step`'s length, or gone. */
function withBetween(blocks: Block[], i: number, step?: Block): Block[] {
  const length = !step ? {} : step.distance_m === undefined ? { recovery_s: step.duration_s } : { recovery_m: step.distance_m };
  return putStep(blocks, [i], { ...without(blocks[i], "recovery_s", "recovery_m"), ...length });
}

/** A run without steps: one length, set by time or by distance. */
function PlainLength({
  workout,
  start,
  paces,
  prefs: { units },
  byTime,
  setByTime,
  onChange,
}: {
  workout: Workout;
  start: Workout;
  paces: Paces;
  prefs: Prefs;
  byTime: boolean;
  setByTime: (byTime: boolean) => void;
  onChange: (workout: Workout) => void;
}) {
  const { distance_m, duration_s } = workout;
  const perMetre = plainPace(start, paces);

  function pick(time: boolean) {
    setByTime(time);
    // A run that came without a time has one only while it's set by time.
    if (time && duration_s === undefined) onChange({ ...workout, duration_s: Math.round(distance_m * perMetre) });
    if (!time && start.duration_s === undefined) onChange(without(workout, "duration_s"));
  }

  return (
    <>
      {byTime && duration_s !== undefined ? (
        <Stepper label="Length" value={duration_s} options={LENGTHS_S} show={runTime} backup={`about ${distance(distance_m, units)}`} less="Shorter" more="Longer" onPick={(s) => onChange({ ...workout, duration_s: s, distance_m: Math.round(s / perMetre) })} />
      ) : (
        <Stepper
          label="Length"
          value={distance_m}
          options={HALVES.map((n) => Math.round(n * METRES[units]))}
          show={(m) => `${dist(m, units)} ${units}`}
          less="Shorter"
          more="Longer"
          onPick={(m) => onChange({ ...workout, distance_m: m, ...(duration_s !== undefined && { duration_s: Math.round(m * perMetre) }) })}
        />
      )}
      <Segmented
        legend="Set the length by"
        name="length-by"
        options={[
          { value: "time", label: "By time" },
          { value: "distance", label: "By distance" },
        ]}
        value={byTime && duration_s !== undefined ? "time" : "distance"}
        onPick={(picked) => pick(picked === "time")}
      />
    </>
  );
}

/** How hard a step is, in four heights: standing, easy, steady, fast. */
function effort(step: Block, paces: Paces): string {
  const kind = stepKind(step.label);
  if (kind === "rest") return "h-1/6";
  if (kind === "recovery") return "h-1/4";
  const { distance_m, duration_s } = stepTotals([step], paces);
  const fast = kind === "strides" || (distance_m > 0 && (duration_s / distance_m) * 1000 < paces.easy * 0.93) || ["z3", "z4", "z5"].includes(step.zone ?? "");
  return fast ? "h-full" : "h-1/2";
}

/** The workout's effort from start to finish: each step as wide as it's long and as tall as it's hard. */
function Effort({ blocks, paces }: { blocks: Block[]; paces: Paces }) {
  return (
    <div role="img" aria-label="Effort through the workout" className="flex h-13 items-end gap-0.5">
      {unrolled(blocks).map((step, n) => {
        const height = effort(step, paces);
        return <span key={n} className={`min-w-px rounded-sm ${height} ${height === "h-full" ? "bg-accent" : "bg-quiet/40"}`} style={{ flexGrow: stepTotals([step], paces).duration_s }} />;
      })}
    </div>
  );
}

/** Where the run is going, or how to pick. */
function MoveWords({ move, to }: { move: Props["move"]; to?: string }) {
  if (!move) return null;
  const day = move.days.find((d) => d.date === to);
  return (
    <p aria-live="polite" className="text-sm text-muted">
      {to !== move.current
        ? day?.run
          ? `Swaps with the ${day.run.toLowerCase()} on ${shortDayLabel(to!)} when you save.`
          : `Moves to ${shortDayLabel(to!)} when you save.`
        : `${move.plannedOn ? `Moved from ${shortDayLabel(move.plannedOn)}. ` : ""}Pick a day that has a run and the two swap.`}
    </p>
  );
}

/** "Delete run", which asks once more, with the safety rules' notes, before it does. */
function DeleteRun({ action, warnings }: NonNullable<Props["remove"]>) {
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<{ error: string }>();
  const [pending, start] = useTransition();

  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className={`flex-1 cursor-pointer ${SECONDARY_BUTTON}`}>
        Delete run
      </button>
    );
  }
  return (
    <section aria-label="Delete run" className="flex basis-full flex-col gap-3">
      <p role="status" className="text-sm text-muted">
        Delete this run from your plan?
      </p>
      {warnings.map((warning) => (
        <SafetyNote key={warning}>{warning}</SafetyNote>
      ))}
      <SavedNotes result={result} />
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" disabled={pending} onClick={() => setAsking(false)} className={`cursor-pointer ${SECONDARY_BUTTON}`}>
          Keep it
        </button>
        <button type="button" disabled={pending} onClick={() => start(async () => setResult(await action()))} className={`cursor-pointer ${PRIMARY_BUTTON}`}>
          {pending ? "Deleting…" : "Delete"}
        </button>
      </div>
    </section>
  );
}

/** The weeks as a calendar: each day over what's on it, as it would be with the run on `to`. */
function Days({
  days,
  current,
  today,
  to,
  figure,
  onPick,
}: NonNullable<Props["move"]> & { to: string; figure?: string; onPick: (date: string) => void }) {
  const swapped = days.find((d) => d.date === to)?.figure;
  return (
    <div className="-mx-2 grid grid-cols-7 gap-x-0.5 gap-y-1">
      {days.slice(0, 7).map((d) => (
        <span key={d.date} aria-hidden="true" className="text-center text-xs text-muted">
          {weekday(d.date)}
        </span>
      ))}
      {days.map((day) => {
        const picked = day.date === to;
        const from = day.date === current;
        const label = from
          ? `${shortDayLabel(day.date)}, where it is now`
          : `${shortDayLabel(day.date)}${day.blocked ? `: ${day.blocked}` : day.run ? `, swapping with the ${day.run.toLowerCase()}` : ""}`;
        return (
          <button
            key={day.date}
            type="button"
            aria-label={label}
            aria-pressed={picked}
            disabled={!!day.blocked}
            onClick={() => onPick(day.date)}
            className={`flex h-13 cursor-pointer flex-col items-center justify-center rounded-card active:opacity-70 disabled:cursor-default ${FOCUS_RING} ${
              picked ? "bg-action text-on-action" : from ? "ring-2 ring-quiet ring-inset" : day.blocked || day.date < today ? "text-muted" : ""
            }`}
          >
            <span className={`leading-5 ${day.blocked ? "" : "font-semibold"}`}>{dayOfMonth(day.date)}</span>
            <span className={`h-4 text-xs ${picked ? "" : "text-muted"}`}>{picked ? figure : from ? swapped : day.figure}</span>
          </button>
        );
      })}
    </div>
  );
}
