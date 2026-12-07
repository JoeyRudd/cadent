// Who is signed in. Server-only. Every page and server action calls verifySession() itself:
// proxy.ts only checks that a cookie exists, which is not proof of a session.

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { auth } from "./auth";
import { DEFAULT_PREFS, MEASURES, UNITS, type Measure, type Prefs, type Units } from "./format";
import { DEFAULT_TIME_ZONE, isTimeZone } from "./plan";

export type SessionUser = { id: string; name: string; email: string; timeZone: string; prefs: Prefs };

/** The signed-in user, or undefined. Reads the request, so call it behind <Suspense>. */
export const currentUser = cache(async (): Promise<SessionUser | undefined> => {
  const session = await (await auth()).api.getSession({ headers: await headers() });
  if (!session) return undefined;
  const { id, name, email, timeZone, units, measure } = session.user;
  return {
    id,
    name,
    email,
    timeZone: timeZone && isTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE,
    prefs: {
      units: UNITS.includes(units as Units) ? (units as Units) : DEFAULT_PREFS.units,
      measure: MEASURES.includes(measure as Measure) ? (measure as Measure) : DEFAULT_PREFS.measure,
    },
  };
});

/** The signed-in user, or sends the visitor to /login. */
export async function verifySession(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}
