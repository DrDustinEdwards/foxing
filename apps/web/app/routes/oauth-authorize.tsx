// The page an AI app sends a reader to: what it may see and change, then Allow or Deny. Allowing makes a connection (core
// domain/connections.ts) and gives its key to the sign-in the app gets (lib/mcp/oauth.server.ts).
import { AuthorizationError, CimdFetchError } from "@cloudflare/workers-oauth-provider";
import { readForm } from "@dustinedwards/site-runtime/body";
import { PRIVATE_PAGE_HEADERS } from "@dustinedwards/site-runtime/edge-cache";
import { clientIp } from "@dustinedwards/site-runtime/http";
import { describeRedirect } from "@dustinedwards/site-runtime/mcp-login";
import { checkRateLimit } from "@dustinedwards/site-runtime/mcp-server";
import { connectionsDomain, createDb, DomainError } from "@foxing/core";
import { ConsentRefusal, ConsentScreen } from "capsomer/react/consent";
import "capsomer/banner.css";
import "capsomer/panel.css";
import "capsomer/consent.css";
import type { FormHTMLAttributes } from "react";
import { data, Form, redirect, useNavigation } from "react-router";
import { Wordmark } from "~/components/wordmark";
import { cloudflareContext } from "~/context";
import { type GrantProps, oauthApi, SCOPES } from "~/lib/mcp/oauth.server";
import { readerOf, requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import { signInFrom } from "~/lib/sign-in-path";
import { sourceOfApp, withVia } from "~/lib/signup-source";
import type { Route } from "./+types/oauth-authorize";

export const handle = { hydrate: true, privatePage: true };
export const headers = () => PRIVATE_PAGE_HEADERS;
export const meta = () => noindexPageMeta("Connect an app | Foxing");

const EXPIRED = "This request is no longer good. Start again from the app you are connecting.";
const TOO_MANY = "Too many tries. Wait a minute, then try again.";

const refusal = (title: string, message: string, status: number) =>
  data({ ok: false as const, title, message }, { status });

/** An app that describes itself at its own address has that page fetched, so one visitor cannot ask for many. */
const slow = async (env: Env, request: Request) =>
  !(await checkRateLimit(env.RATE_LIMITER, `oauth-authorize:${clientIp(request)}`, 30)).allowed;

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  if (await slow(env, request)) return refusal("Too many tries", TOO_MANY, 429);
  const oauth = oauthApi(env);
  try {
    const asked = await oauth.parseAuthRequest(request);
    // An app Foxing cannot place is refused before anyone is asked to sign in.
    const app = await oauth.describeConsent(asked);
    if (!(await readerOf(env, request)))
      throw redirect(withVia(signInFrom(request), sourceOfApp(asked.redirectUri)));
    const { user, profile } = await requireProfile(context, request);
    const consent = await oauth.beginConsent(asked);
    const goesTo = describeRedirect(app.redirectUri);
    return data(
      {
        ok: true as const,
        name: app.clientName.slice(0, 80),
        publishedBy: app.clientDomain ?? null,
        goesTo: goesTo.host,
        warning: goesTo.warning,
        account: { name: profile.displayName ?? profile.username, email: user.email },
        handle: consent.handle,
      },
      { headers: consent.headers },
    );
  } catch (err) {
    if (err instanceof AuthorizationError || err instanceof CimdFetchError)
      return refusal("This app cannot connect", EXPIRED, 400);
    throw err;
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext);
  if (await slow(env, request)) return data({ error: TOO_MANY }, { status: 429 });
  const { user } = await requireProfile(context, request);
  const form = await readForm(request, 16 * 1024);
  const handle = String(form.get("handle") ?? "");
  const oauth = oauthApi(env);
  try {
    if (form.get("intent") !== "allow") {
      const denied = await oauth.denyConsent(request, handle);
      return redirect(denied.redirectTo, { headers: denied.headers });
    }
    const canWrite = form.get("allow_write") === "1";
    const { request: asked, headers } = await oauth.approveConsent(request, handle, {
      scope: canWrite ? SCOPES.all : [SCOPES.read],
    });
    const { clientName } = await oauth.describeConsent(asked);
    const { key } = await connectionsDomain.startConnection(createDb(env.DB), user.id, {
      name: clientName.slice(0, 80),
      canWrite,
    });
    const { redirectTo } = await oauth.completeAuthorization({
      request: asked,
      userId: user.id,
      metadata: null,
      scope: asked.scope,
      props: { key } satisfies GrantProps,
    });
    return redirect(redirectTo, { headers });
  } catch (err) {
    if (err instanceof AuthorizationError || err instanceof CimdFetchError)
      return data({ error: EXPIRED }, { status: 400 });
    if (err instanceof DomainError) return data({ error: err.message }, { status: 409 });
    throw err;
  }
}

// React Router's Form, so the way back to the app is a move the page makes: the page's own policy stops a form that leaves the site.
const PostForm = ({ className, children }: FormHTMLAttributes<HTMLFormElement>) => (
  <Form method="post" className={className}>
    {children}
  </Form>
);

export default function Authorize({ loaderData, actionData }: Route.ComponentProps) {
  const intent = useNavigation().formData?.get("intent");
  if (!loaderData.ok)
    return <ConsentRefusal title={loaderData.title}>{loaderData.message}</ConsentRefusal>;
  return (
    <ConsentScreen
      client={loaderData.name}
      product="Foxing"
      publishedBy={loaderData.publishedBy}
      redirectHost={loaderData.goesTo}
      redirectWarning={loaderData.warning}
      account={loaderData.account}
      can={[
        "See your shelves, your place in each book, and your stars.",
        "See your notes and saved passages.",
        "See your reading record and your goal.",
        "See your clubs, the chapter that is due, and the next meeting.",
      ]}
      write={{
        items: [
          "Save your place and move books between your shelves.",
          "Save notes and stars that only you can see.",
        ],
        defaultChecked: true,
      }}
      error={actionData?.error}
      hidden={{ handle: loaderData.handle }}
      submitting={intent === "allow" || intent === "deny" ? intent : null}
      brand={<Wordmark label="Foxing" />}
      footnote="It cannot delete anything. It never sees your messages or payments. Turn it off at any time in Settings."
      Form={PostForm}
    />
  );
}
