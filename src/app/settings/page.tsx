import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { AppearancePicker } from "@/components/AppearancePicker";
import { Chevron } from "@/components/Chevron";
import { ClaudeConnect } from "@/components/ClaudeConnect";
import { GarminConnect } from "@/components/GarminConnect";
import { ROW_LINK, TEXT_BUTTON } from "@/components/iconButton";
import { PlanImport } from "@/components/PlanImport";
import { type Option, SavedSelectRow } from "@/components/SelectRow";
import { SETTINGS_ROW, SettingsGroup, SettingsSummary } from "@/components/SettingsGroup";
import { planFindings } from "@/lib/changes";
import { dayLabel } from "@/lib/format";
import { garminAccount } from "@/lib/garmin";
import { claudeConnected, connectorUrls } from "@/lib/oauth";
import { localDate } from "@/lib/plan";
import { getPlan } from "@/lib/plans";
import { type SessionUser, verifySession } from "@/lib/session";

import { signOut } from "../login/actions";
import { savePrefs, saveTimeZone } from "./actions";

export default function SettingsPage() {
  return (
    <main className="mx-auto max-w-md px-5 py-7 md:max-w-3xl">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <Suspense fallback={<SettingsPlaceholder />}>
        <Settings />
      </Suspense>
    </main>
  );
}

/** Empty blocks the size of the groups, so the page doesn't jump when they stream in. */
function SettingsPlaceholder() {
  return (
    <div aria-hidden="true">
      {["h-44", "h-26", "h-52", "h-20"].map((height) => (
        <div key={height} className="mt-7 pt-7 md:mt-10 md:grid md:grid-cols-3 md:gap-8 md:pt-0">
          <div className={`rounded-card bg-surface md:col-span-2 md:col-start-2 ${height}`} />
        </div>
      ))}
    </div>
  );
}

// Reads the session, the user's plan and their connections, so it renders per request instead of at build time.
async function Settings() {
  await connection();
  const user = await verifySession();
  return (
    <>
      <TrainingPlan user={user} />
      <Connections userId={user.id} />
      <Preferences user={user} />
      <SettingsGroup title="Account">
        <SettingsSummary name={user.name} detail={user.email}>
          <form action={signOut}>
            <button type="submit" className={`-mr-3 cursor-pointer whitespace-nowrap ${TEXT_BUTTON}`}>
              Sign out
            </button>
          </form>
        </SettingsSummary>
      </SettingsGroup>
    </>
  );
}

function TrainingPlan({ user }: { user: SessionUser }) {
  const plan = getPlan(user.id);
  const weeks = plan?.weeks.length;
  return (
    <SettingsGroup title="Training plan">
      {plan && (
        <SettingsSummary name={plan.name} detail={`${weeks} ${weeks === 1 ? "week" : "weeks"} · Race ${dayLabel(plan.race.date)}`} />
      )}
      {plan && (
        <Link href="/check?from=settings" className={`${SETTINGS_ROW} ${ROW_LINK}`}>
          <span className="flex-1">Plan check</span>
          <CheckResult user={user} />
          <Chevron />
        </Link>
      )}
      <PlanImport replacing={plan !== undefined} />
    </SettingsGroup>
  );
}

/** What the safety rules say about the plan, in a word or two. */
function CheckResult({ user }: { user: SessionUser }) {
  const findings = planFindings(user.id, localDate(new Date(), user.timeZone));
  if (!findings) return null;
  if (findings.length === 0) return <span className="text-muted">Looks safe</span>;
  const errors = findings.some((f) => f.severity === "error");
  return (
    <span className={errors ? "text-warning" : "text-off-plan"}>
      {findings.length === 1 ? "1 safety note" : `${findings.length} safety notes`}
    </span>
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
  // Keyed so connecting or disconnecting starts each row fresh, its sheet closed.
  return (
    <SettingsGroup title="Connections">
      <GarminConnect key={`garmin ${garmin !== undefined}`} account={garmin} />
      <ClaudeConnect key={`claude ${claude}`} mcpUrl={connectorUrls()?.mcp} connected={claude} />
    </SettingsGroup>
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
