import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { ClaudeApprove } from "@/components/ClaudeApprove";
import { HeroWords } from "@/components/Hero";
import { PAGE, PagePlaceholder, Sheet, Top } from "@/components/Page";
import { checkAuthorize, connectorUrls, type AuthorizeRequest } from "@/lib/oauth";
import { verifySession } from "@/lib/session";

import { allow } from "./actions";

export const metadata: Metadata = { title: "Connect Claude · Cadent" };

const FIELDS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "resource", "state"] as const;

// Claude's OAuth authorization endpoint (lib/oauth.ts). The signed-in user is whose data Claude gets.
export default function Connect({ searchParams }: PageProps<"/connect">) {
  return (
    <main className={PAGE}>
      <Suspense fallback={<PagePlaceholder />}>
        <Approval searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Reads the request and the database, so it renders per request instead of at build time.
async function Approval({ searchParams }: Pick<PageProps<"/connect">, "searchParams">) {
  await connection();
  await verifySession();
  const params = await searchParams;
  const request: AuthorizeRequest = Object.fromEntries(
    FIELDS.flatMap((f) => (typeof params[f] === "string" ? [[f, params[f]]] : [])),
  );
  const urls = connectorUrls();
  const checked = urls ? checkAuthorize(request, urls) : { error: "The Claude connector is off." };
  const problem = "error" in checked ? checked.error : undefined;
  // Only built once checkAuthorize matched redirect_uri to Claude's registered callback.
  const cancel = problem ? undefined : new URL(request.redirect_uri!);
  cancel?.searchParams.set("error", "access_denied");
  if (request.state) cancel?.searchParams.set("state", request.state);

  return (
    <>
      <Top narrow title="Cadent">
        <HeroWords
          over="Your training"
          title="Connect Claude"
          details={[
            "Claude will use your own Claude plan to read your training plan, runs and sleep, and to move runs or change their distance. The plan’s safety rules still apply to every change.",
          ]}
        />
      </Top>
      <Sheet narrow className="gap-5">
        {problem || !cancel ? (
          <p role="alert" className="text-off-plan">
            {problem}
          </p>
        ) : (
          <>
            <p>
              Sends you back to <span className="font-semibold">{cancel.host}</span>.
            </p>
            <ClaudeApprove request={request} allow={allow} cancel={cancel.toString()} />
          </>
        )}
      </Sheet>
    </>
  );
}
