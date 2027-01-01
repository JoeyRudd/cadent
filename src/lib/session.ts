// Who is signed in. Server-only. Every page and server action calls verifySession() itself:
// proxy.ts only checks that a cookie exists, which is not proof of a session.

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { accessEmail, throughAccess } from "./access";
import { accountFor, auth, type Account } from "./auth";
import { DEFAULT_PREFS, MEASURES, UNITS, type Measure, type Prefs, type Units } from "./format";
import { DEFAULT_TIME_ZONE, isTimeZone } from "./plan";

export type SessionUser = { id: string; name: string; email: string; timeZone: string; prefs: Prefs };

/** The signed-in user, or undefined. Reads the request, so call it behind <Suspense>. */
export const currentUser = cache(async (): Promise<SessionUser | undefined> => {
  const account = await signedIn(await headers());
  if (!account) return undefined;
  const { id, name, email, timeZone, units, measure } = account;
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

/** Through Cloudflare, Access alone says who it is: a Cadent session cookie is never looked at, so the two can't disagree. */
async function signedIn(requestHeaders: Headers): Promise<Account | undefined> {
  if (throughAccess(requestHeaders)) {
    const email = await accessEmail(requestHeaders);
    return email === undefined ? undefined : accountFor(email);
  }
  return (await (await auth()).api.getSession({ headers: requestHeaders }))?.user;
}

/** The signed-in user, or sends the visitor to /login. */
export async function verifySession(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}
