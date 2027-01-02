import Link from "next/link";
import { headers } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";

import { AppearancePicker } from "@/components/AppearancePicker";
import { Chevron } from "@/components/Chevron";
import { ClaudeConnect } from "@/components/ClaudeConnect";
import { EarlierPlan } from "@/components/EarlierPlan";
import { GarminConnect } from "@/components/GarminConnect";
import { HeroWords } from "@/components/Hero";
import { FOCUS_RING, RAISED_BUTTON, ROW_LINK } from "@/components/iconButton";
import { LoadingSettings } from "@/components/Loading";
import { Page, Sheet, Top } from "@/components/Page";
import { PlanImport } from "@/components/PlanImport";
import { type Option, SavedSelectRow } from "@/components/SelectRow";
import { SETTINGS_ROW, SettingsGroup } from "@/components/SettingsGroup";
import { accessLogout, throughAccess } from "@/lib/access";
import { planFindings } from "@/lib/changes";
import { getDraft, livePlanId, previousPlan } from "@/lib/drafts";
import { dayLabel } from "@/lib/format";
import { garminAccount } from "@/lib/garmin";
import { DEEPER } from "@/lib/navigation";
import { claudeConnected, connectorUrls } from "@/lib/oauth";
import { localDate } from "@/lib/plan";
import { getPlan } from "@/lib/plans";
import { type SessionUser, verifySession } from "@/lib/session";
import { savedShoes } from "@/lib/shoes";

import { signOut } from "../login/actions";
import { goBackToPlan } from "../plan/actions";
import { savePrefs, saveTimeZone } from "./actions";

export default function SettingsPage() {
  return (
    <Page>
      <Suspense fallback={<LoadingSettings />}>
        <Settings />
      </Suspense>
    </Page>
  );
}

// Reads the session, the user's plan and their connections, so it renders per request instead of at build time.
async function Settings() {
  await connection();
  const user = await verifySession();
  return (
    <>
      <Top title="Settings">
        <TrainingPlan user={user} />
      </Top>
      <Sheet className="md:grid-cols-2 md:items-start md:gap-x-12">
        <Connections userId={user.id} />
        <Earlier user={user} />
        <SettingsGroup title="Gear">
          <Link href="/shoes" transitionTypes={DEEPER} className={`${SETTINGS_ROW} ${ROW_LINK}`}>
            <span className="flex-1 font-medium">Shoes</span>
            <ShoeCount userId={user.id} />
            <Chevron />
          </Link>
        </SettingsGroup>
        <Preferences user={user} />
        <section>
          <h2 className="text-lg font-semibold">Account</h2>
          <div className="mt-1 flex min-h-14 items-center gap-3">
            <div className="min-w-0 flex-1 wrap-anywhere">
              <p className="font-medium">{user.name}</p>
              <p className="text-sm text-muted">{user.email}</p>
            </div>
            <SignOut />
          </div>
        </section>
      </Sheet>
    </>
  );
}

/** Through Cloudflare Access it's Access that has to sign them out, or it would let them straight back in. */
async function SignOut() {
  const requestHeaders = await headers();
  const style = `flex h-11 cursor-pointer items-center rounded-full bg-soft px-5 text-sm font-semibold whitespace-nowrap active:opacity-80 ${FOCUS_RING}`;
  if (throughAccess(requestHeaders)) {
    return (
      <a href={accessLogout(requestHeaders)} className={style}>
        Sign out
      </a>
    );
  }
  return (
    <form action={signOut}>
      <button type="submit" className={style}>
        Sign out
      </button>
    </form>
  );
}

function TrainingPlan({ user }: { user: SessionUser }) {
  const plan = getPlan(user.id);
  const draft = getDraft(user.id, localDate(new Date(), user.timeZone));
  const ways = (
    <>
      <Link href="/plan/new?from=settings" transitionTypes={DEEPER} className={RAISED_BUTTON}>
        New plan
      </Link>
      <PlanImport draft={draft?.version} hasPlan={plan !== undefined} />
    </>
  );
  if (!plan) {
    return (
      <HeroWords over="Training plan" title="No plan yet" details={["Build one from your usual week, or import one. Then see today’s run, your week and a safety check."]}>
        <div className="grid grid-cols-2 gap-2.5">
          {ways}
          {draft && (
            <Link href="/plan?from=settings" transitionTypes={DEEPER} className={`col-span-2 ${RAISED_BUTTON}`}>
              Open your draft
            </Link>
          )}
        </div>
      </HeroWords>
    );
  }
  const weeks = plan.weeks.length;
  return (
    <HeroWords
      over="Training plan"
      title={plan.name}
      line={`Race on ${dayLabel(plan.race.date)}`}
      details={[
        <>
          {weeks} {weeks === 1 ? "week" : "weeks"}
          <CheckResult user={user} />
        </>,
      ]}
    >
      <div className="grid grid-cols-2 gap-2.5">
        <Link href="/plan?from=settings" transitionTypes={DEEPER} className={RAISED_BUTTON}>
          Edit plan
        </Link>
        <Link href="/check?from=settings" transitionTypes={DEEPER} className={RAISED_BUTTON}>
          Plan check
        </Link>
        {ways}
      </div>
    </HeroWords>
  );
}

/** What the safety rules say about the plan, in a few words after its length. */
function CheckResult({ user }: { user: SessionUser }) {
  const findings = planFindings(user.id, localDate(new Date(), user.timeZone));
  if (!findings) return null;
  if (findings.length === 0) return ", and the plan looks safe";
  const errors = findings.some((f) => f.severity === "error");
  return (
    <>
      {", "}
      <span className={errors ? "text-warning" : "text-off-plan"}>
        {findings.length === 1 ? "1 safety note" : `${findings.length} safety notes`}
      </span>
    </>
  );
}

/** The plan before this one, when there is one to go back to. */
function Earlier({ user }: { user: SessionUser }) {
  const previous = previousPlan(user.id);
  if (!previous || !getPlan(user.id)) return null;
  const id = livePlanId(user.id, localDate(new Date(), user.timeZone));
  return (
    <SettingsGroup title="Plan">
      <EarlierPlan name={previous.name} goBack={goBackToPlan.bind(null, id)} />
    </SettingsGroup>
  );
}

function Connections({ userId }: { userId: string }) {
  const garmin = garminAccount(userId);
  let claude = false;
  try {
    claude = claudeConnected(userId);
  } catch (error) {
    console.error("Couldn't read Claude's connection", error);
  }
  const mcpUrl = connectorUrls()?.mcp;
  // Keyed so connecting or disconnecting starts each row fresh, its sheet closed.
  return (
    <SettingsGroup title="Connections">
      <GarminConnect key={`garmin ${garmin !== undefined}`} account={garmin} />
      {/* Off unless whoever hosts Cadent turns it on. */}
      {(mcpUrl || claude) && <ClaudeConnect key={`claude ${claude}`} mcpUrl={mcpUrl} connected={claude} />}
    </SettingsGroup>
  );
}

/** How many pairs are in use, or a nudge to add the first. */
function ShoeCount({ userId }: { userId: string }) {
  const { shoes } = savedShoes(userId);
  if (shoes.length === 0) return <span className="font-medium text-accent">Add</span>;
  const pairs = shoes.filter((s) => !s.retired).length;
  return (
    <span className="text-muted">
      {pairs} {pairs === 1 ? "pair" : "pairs"}
    </span>
  );
}

function Preferences({ user }: { user: SessionUser }) {
  return (
    <SettingsGroup title="Preferences">
      <AppearancePicker />
      <SavedSelectRow
        label="Show runs by"
        name="measure"
        options={[
          { value: "time", label: "Time" },
          { value: "distance", label: "Distance" },
        ]}
        value={user.prefs.measure}
        action={savePrefs}
      />
      <SavedSelectRow
        label="Units"
        name="units"
        options={[
          { value: "km", label: "Kilometres" },
          { value: "mi", label: "Miles" },
        ]}
        value={user.prefs.units}
        action={savePrefs}
      />
      <SavedSelectRow label="Time zone" name="timeZone" options={zones(user.timeZone)} value={user.timeZone} action={saveTimeZone} />
    </SettingsGroup>
  );
}

/** Every zone the runtime knows, by region, plus `current` in case it's one the list leaves out (like "UTC"). */
function zones(current: string): Option<string>[] {
  const all = Intl.supportedValuesOf("timeZone");
  return (all.includes(current) ? all : [current, ...all]).map((zone) => {
    const slash = zone.indexOf("/");
    return { value: zone, label: zone.slice(slash + 1).replaceAll("_", " "), group: slash > 0 ? zone.slice(0, slash) : undefined };
  });
}
