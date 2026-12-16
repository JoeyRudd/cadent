import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { AppearancePicker } from "@/components/AppearancePicker";
import { ChoicePicker } from "@/components/ChoicePicker";
import { ClaudeConnect } from "@/components/ClaudeConnect";
import { GarminConnect } from "@/components/GarminConnect";
import { Chevron } from "@/components/Chevron";
import { INPUT, ROW_LINK, SECONDARY_BUTTON } from "@/components/iconButton";
import { PlanImport } from "@/components/PlanImport";
import { dayLabel } from "@/lib/format";
import { garminAccount } from "@/lib/garmin";
import { claudeConnected, connectorUrls } from "@/lib/oauth";
import { getPlan } from "@/lib/plans";
import { verifySession } from "@/lib/session";

import { signOut } from "../login/actions";
import { savePrefs, saveTimeZone } from "./actions";

export default function Settings() {
  return (
    <main className="mx-auto max-w-md px-5 py-7">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <section className="mt-4 flex flex-col gap-3.5 rounded-card border border-line bg-surface p-4.5">
        <div>
          <h2 className="font-semibold">Appearance</h2>
          <p className="text-sm text-muted">System follows your phone&apos;s light or dark mode.</p>
        </div>
        <AppearancePicker />
      </section>

      <Suspense fallback={<div aria-hidden="true" className="mt-4 h-48 rounded-card bg-surface" />}>
        <Units />
      </Suspense>

      <Suspense fallback={<div aria-hidden="true" className="mt-4 h-32 rounded-card bg-surface" />}>
        <Account />
      </Suspense>

      <Suspense fallback={<div aria-hidden="true" className="mt-4 h-64 rounded-card bg-surface" />}>
        <Plan />
      </Suspense>

      <Suspense fallback={<div aria-hidden="true" className="mt-4 h-48 rounded-card bg-surface" />}>
        <Garmin />
      </Suspense>

      <Suspense fallback={<div aria-hidden="true" className="mt-4 h-32 rounded-card bg-surface" />}>
        <Claude />
      </Suspense>
    </main>
  );
}

/** Every zone the runtime knows, plus `current` in case it's one the list leaves out (like "UTC"). */
function zones(current: string): string[] {
  const all = Intl.supportedValuesOf("timeZone");
  return all.includes(current) ? all : [current, ...all];
}

// Reads the session, so it renders per request instead of at build time.
async function Units() {
  await connection();
  const { prefs } = await verifySession();
  return (
    <section className="mt-4 flex flex-col gap-3.5 rounded-card border border-line bg-surface p-4.5">
      <div>
        <h2 className="font-semibold">Runs</h2>
        <p className="text-sm text-muted">Time shows a run as &ldquo;65 min&rdquo; with the distance beneath, for runs the plan sets by time.</p>
      </div>
      <ChoicePicker
        legend="Show runs by"
        name="measure"
        options={[
          { value: "time", label: "Time" },
          { value: "distance", label: "Distance" },
        ]}
        value={prefs.measure}
        action={savePrefs}
      />
      <ChoicePicker
        legend="Distances in"
        name="units"
        options={[
          { value: "km", label: "Kilometres" },
          { value: "mi", label: "Miles" },
        ]}
        value={prefs.units}
        action={savePrefs}
      />
    </section>
  );
}

// Reads the session, so it renders per request instead of at build time.
async function Account() {
  await connection();
  const user = await verifySession();
  return (
    <section className="mt-4 flex flex-col gap-3.5 rounded-card border border-line bg-surface p-4.5">
      <div>
        <h2 className="font-semibold">Account</h2>
        <p className="text-sm text-muted">
          Signed in as {user.name} ({user.email}).
        </p>
      </div>
      <form action={saveTimeZone} className="flex flex-col gap-1.5 text-sm">
        <label htmlFor="timeZone">Time zone</label>
        <div className="flex gap-2">
          <select id="timeZone" name="timeZone" defaultValue={user.timeZone} className={`${INPUT} min-w-0 flex-1`}>
            {zones(user.timeZone).map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </select>
          <button type="submit" className={`${SECONDARY_BUTTON} px-4`}>
            Save
          </button>
        </div>
        <p className="text-muted">Decides which day is today, and when a run counts toward its day.</p>
      </form>
      <form action={signOut}>
        <button type="submit" className={`${SECONDARY_BUTTON} w-full`}>
          Sign out
        </button>
      </form>
    </section>
  );
}

// Reads the user's plan, so it renders per request instead of at build time.
async function Plan() {
  await connection();
  const user = await verifySession();
  const plan = getPlan(user.id);
  const current = plan && { name: plan.name, weeks: plan.weeks.length, race: dayLabel(plan.race.date) };
  return (
    <>
      <PlanImport current={current} />
      {plan && (
        <Link
          href="/check?from=settings"
          className={`mt-4 flex min-h-11 items-center gap-2 rounded-card border border-line bg-surface px-4.5 py-3 font-medium ${ROW_LINK}`}
        >
          <span className="flex-1">Check the plan against the safety rules</span>
          <Chevron />
        </Link>
      )}
    </>
  );
}

// Reads the saved token, so it renders per request instead of at build time.
async function Garmin() {
  await connection();
  const user = await verifySession();
  const account = garminAccount(user.id);
  // Keyed so connecting or disconnecting starts the form fresh.
  return <GarminConnect key={account ? "connected" : "disconnected"} account={account} />;
}

// Reads the environment and saved tokens, so it renders per request instead of at build time.
async function Claude() {
  await connection();
  const user = await verifySession();
  let connected = false;
  try {
    connected = claudeConnected(user.id);
  } catch (error) {
    console.error("Couldn't read Claude's connection", error);
  }
  return <ClaudeConnect mcpUrl={connectorUrls()?.mcp} connected={connected} />;
}
