import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { HeroFigure, HeroWords } from "@/components/Hero";
import { LoadingShoes } from "@/components/Loading";
import { Page, Sheet, Top } from "@/components/Page";
import { SavedSelectRow } from "@/components/SelectRow";
import { SettingsGroup } from "@/components/SettingsGroup";
import { AddShoes, ShoeRow } from "@/components/ShoeForm";
import { activitiesBetween } from "@/lib/activities";
import { longTime, shortDayLabel, targetText, wholeDistance, type Units } from "@/lib/format";
import { currentPlan } from "@/lib/moves";
import { localDate, nextRun, runOn, type Plan } from "@/lib/plan";
import { verifySession } from "@/lib/session";
import { SHOE_KINDS, shoeKind, shoeName, wornTime, type WornShoe } from "@/lib/shoekinds";
import { shoeFor, shoesOf, usualPace, usualShoes } from "@/lib/shoes";
import { addDays, isRun } from "@/lib/week";

import { saveUsualShoe } from "./actions";

export const metadata: Metadata = { title: "Shoes · Cadent" };

const BACK = { href: "/settings", label: "Back to Settings" };

export default function ShoesPage() {
  return (
    <Page>
      <Suspense fallback={<LoadingShoes />}>
        <Shoes />
      </Suspense>
    </Page>
  );
}

// Reads the clock and the database, so it renders per request instead of at build time.
async function Shoes() {
  await connection();
  const user = await verifySession();
  const { units } = user.prefs;
  const today = localDate(new Date(), user.timeZone);
  const plan = currentPlan(user.id, today);
  const saved = shoesOf(user.id, plan, today);
  const shared = { units, pace_s_per_km: usualPace(user.id, today) };

  if (saved.worn.length === 0) {
    return (
      <>
        <Top narrow back={BACK} title="Shoes">
          <HeroWords over="Your shoes" title="No shoes yet" details={["Add a pair and your runs count towards it."]}>
            <AddShoes first {...shared} />
          </HeroWords>
        </Top>
        <Sheet narrow />
      </>
    );
  }

  const run = plan && upNext(plan, today, activitiesBetween(user.id, today, today).some(isRun));
  const next = run && shoeFor(saved, plan, run.date).shoe;
  const worn = saved.worn.find((s) => s.id === next?.id);
  const active = saved.worn.filter((s) => !s.retired);
  const retired = saved.worn.filter((s) => s.retired);
  const most = Math.max(1, ...saved.worn.map((s) => s.distance_m));
  const usual = usualShoes(saved);
  const rows = (shoes: WornShoe[]) =>
    shoes.map((shoe) => <ShoeRow key={shoe.id} shoe={shoe} share={shoe.distance_m / most} next={shoe.id === worn?.id} {...shared} />);

  return (
    <>
      <Top narrow back={BACK} title="Shoes">
        {run && worn ? (
          <HeroWords
            over={`Next run, ${shoeKind(run.type).label.toLowerCase()}`}
            title={shoeName(worn)}
            line={`${wholeDistance(worn.distance_m, units)}, ${wornTime(worn)}`}
            details={[`${dayName(run.date, today)}, ${targetText(run, user.prefs)}`]}
          />
        ) : (
          <AllShoes shoes={saved.worn} units={units} />
        )}
      </Top>
      <Sheet narrow>
        <section>
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Your shoes</h2>
            <div className="-mr-3">
              <AddShoes first={false} {...shared} />
            </div>
          </div>
          <div className="-mx-3">{rows(active)}</div>
          {active.length === 0 && <p className="text-muted">Every pair is retired.</p>}
        </section>
        {active.length > 0 && (
          <SettingsGroup title="Which shoes for which run">
            {SHOE_KINDS.map(({ kind, label }) => (
              <SavedSelectRow
                key={kind}
                label={label}
                name="shoe"
                options={[...choices(active, units), { value: "", label: "None" }]}
                value={usual[kind] ?? ""}
                action={saveUsualShoe.bind(null, kind)}
              />
            ))}
            <p className="px-3 pt-1 text-sm text-muted">Counts from your next run. You can change a single run on its page.</p>
          </SettingsGroup>
        )}
        {retired.length > 0 && <SettingsGroup title="Retired">{rows(retired)}</SettingsGroup>}
      </Sheet>
    </>
  );
}

/** The hero without a pair for the next run: everything run in all of them. */
function AllShoes({ shoes, units }: { shoes: WornShoe[]; units: Units }) {
  const sum = (of: "distance_m" | "duration_s") => shoes.reduce((total, s) => total + s[of], 0);
  const [value, unit] = wholeDistance(sum("distance_m"), units).split(" ");
  return <HeroFigure title="In all your shoes" value={value} unit={unit} backup={longTime(sum("duration_s"))} />;
}

/** The run still to do first: today's, unless `done`. */
function upNext(plan: Plan, today: string, done: boolean) {
  return (done ? undefined : runOn(plan, today)) ?? nextRun(plan, today);
}

function dayName(day: string, today: string): string {
  if (day === today) return "Today";
  return day === addDays(today, 1) ? "Tomorrow" : shortDayLabel(day);
}

/** The pairs to pick from. Two of the same model tell apart by their distance. */
function choices(shoes: WornShoe[], units: Units) {
  return shoes.map((shoe) => {
    const name = shoeName(shoe);
    const twin = shoes.some((s) => s.id !== shoe.id && shoeName(s) === name);
    return { value: shoe.id, label: twin ? `${name}, ${wholeDistance(shoe.distance_m, units)}` : name };
  });
}
