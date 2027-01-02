import type { ReactNode } from "react";

import { Arrow } from "@/components/Chevron";
import { HeroFigure, HeroWords } from "@/components/Hero";
import { PLAIN_ICON_BUTTON } from "@/components/iconButton";
import { Sheet, Top } from "@/components/Page";

// What each page shows while it loads: its title over soft outlines in the shape of what's coming, set in the
// same type and layout so nothing jumps when it arrives.

/** Words still to come: an outline the size of `children`, which stand in for them unseen. */
function Words({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className="inline-block scale-y-75 animate-pulse rounded-button bg-quiet/20 text-transparent select-none motion-reduce:animate-none">
      {children}
    </span>
  );
}

/** Anything else still to come; `className` is its size and shape. */
function Shape({ className }: { className: string }) {
  return <span aria-hidden="true" className={`block animate-pulse bg-quiet/20 motion-reduce:animate-none ${className}`} />;
}

const BUTTON = "h-13 flex-1 rounded-full";
const words = (...lines: string[]) => lines.map((line) => <Words key={line}>{line}</Words>);

/** A page's top line. Its Back arrow only holds the place: where it leads isn't known yet. */
function Bar({ title, back }: { title: string; back?: boolean }) {
  return (
    <>
      {back && (
        <span className={`-ml-3 ${PLAIN_ICON_BUTTON}`}>
          <Arrow />
        </span>
      )}
      <p className="flex-1 font-medium">{title}</p>
    </>
  );
}

/** A part of the sheet: its heading over `rows` lines, or whatever else it holds. */
function Part({ heading, rows = 0, children }: { heading: string; rows?: number; children?: ReactNode }) {
  return (
    <section>
      <p className="text-lg font-semibold">
        <Words>{heading}</Words>
      </p>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex min-h-14 items-center justify-between">
          <Words>Easy run, 60 min</Words>
          <Words>9.0 km</Words>
        </div>
      ))}
      {children}
    </section>
  );
}

function Figures() {
  return (
    <div className="mt-3.5 grid grid-cols-3 gap-2">
      {[1, 2, 3].map((n) => (
        <Shape key={n} className="h-12 rounded-button" />
      ))}
    </div>
  );
}

export function LoadingToday() {
  return (
    <>
      <Top bar={<Bar title="Today" />}>
        <HeroFigure title={words("Easy run")} value={words("40")} unit={words("min")} line={words("142 to 158 bpm")} details={words("Zone 2, one steady effort")}>
          <div className="flex gap-2.5">
            <Shape className={BUTTON} />
            <Shape className="h-13 w-20 rounded-full" />
          </div>
        </HeroFigure>
      </Top>
      <Sheet className="md:grid-cols-2 md:items-start md:gap-12">
        <Part heading="Good to go">
          <Figures />
        </Part>
        <Part heading="4 runs, 3 lifts">
          <Shape className="mt-9 h-20 rounded-card" />
        </Part>
      </Sheet>
    </>
  );
}

export function LoadingWeek() {
  return (
    <>
      <Top narrow bar={<p className="flex-1 text-center font-medium">Week</p>}>
        <HeroFigure title={words("Week 26 of 28")} value={words("35.0")} unit={words("km")} line={words("0 min of 3:52 h")} details={words("0 of 4 runs, 1 of 3 lifts", "Lighter week")}>
          <Shape className="h-42 rounded-card" />
        </HeroFigure>
      </Top>
      <Sheet narrow>
        <Part heading="Days" rows={7} />
      </Sheet>
    </>
  );
}

export function LoadingRun() {
  return (
    <>
      <Top narrow bar={<Bar back title="Run" />}>
        <HeroFigure title={words("Easy run")} value={words("40")} unit={words("min")} line={words("142 to 158 bpm")} details={words("Zone 2, one steady effort")}>
          <Shape className="h-13 rounded-full" />
        </HeroFigure>
      </Top>
      <Sheet narrow>
        <Part heading="The session" rows={3} />
        <Part heading="Shoes" rows={1} />
      </Sheet>
    </>
  );
}

export function LoadingPlan() {
  return (
    <>
      <Top narrow bar={<Bar back title="Edit plan" />}>
        <HeroWords over={words("Half Marathon Plan")} title={words("18 weeks to go")} />
      </Top>
      <Sheet narrow>
        <Part heading="Weeks" rows={7} />
      </Sheet>
    </>
  );
}

export function LoadingEditor() {
  return (
    <>
      <Top narrow bar={<Bar back title="Edit run" />}>
        <HeroFigure title={words("Easy run")} value={words("40")} unit={words("min")} />
      </Top>
      <Sheet narrow>
        <Part heading="Length">
          <Shape className="mt-3 h-15 rounded-full" />
        </Part>
      </Sheet>
    </>
  );
}

export function LoadingNight() {
  return (
    <>
      <Top bar={<Bar back title="Last night" />}>
        <HeroWords over="Last night" title={words("Good to go")} details={words("Your HRV is in its usual range. Train as planned.")} />
      </Top>
      <Sheet className="md:grid-cols-2 md:gap-12">
        <Shape className="h-21 rounded-card" />
        <Part heading="Last 14 nights">
          <Shape className="mt-3 h-44 rounded-card" />
        </Part>
      </Sheet>
    </>
  );
}

export function LoadingCheck() {
  return (
    <>
      <Top narrow bar={<Bar back title="Plan check" />}>
        <HeroWords over="Plan check" title={words("Plan looks safe")} details={words("The plan passes every safety rule.")} />
      </Top>
      <Sheet narrow>
        <p className="text-sm">
          <Words>Counts your runs up to the last Garmin sync, 9 h ago, then the plan.</Words>
        </p>
      </Sheet>
    </>
  );
}

export function LoadingShoes() {
  return (
    <>
      <Top narrow bar={<Bar back title="Shoes" />}>
        <HeroWords over={words("Next run, easy")} title={words("Adidas Vomero Plus")} line={words("120 km, 12 h")} details={words("Tomorrow, 60 min")} />
      </Top>
      <Sheet narrow>
        <Part heading="Your shoes" rows={2} />
        <Part heading="Which shoes for which run" rows={4} />
      </Sheet>
    </>
  );
}

export function LoadingSettings() {
  return (
    <>
      <Top title="Settings">
        <HeroWords over="Training plan" title={words("Half Marathon Plan")} line={words("Race on Sunday, May 2")} details={words("28 weeks, and the plan looks safe")}>
          <div className="flex gap-2.5">
            <Shape className={BUTTON} />
            <Shape className={BUTTON} />
          </div>
        </HeroWords>
      </Top>
      <Sheet className="md:grid-cols-2 md:items-start md:gap-x-12">
        <Part heading="Connections" rows={2} />
        <Part heading="Gear" rows={1} />
        <Part heading="Preferences" rows={4} />
      </Sheet>
    </>
  );
}
