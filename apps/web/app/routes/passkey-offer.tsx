// After a sign-in: offer a passkey unless they have one, said "Not now" in the last 30 days, or the device cannot make one. `next` is a path on this site only.
import {
  dismissPasskeyOffer,
  sessionLookup,
  shouldOfferPasskey,
} from "@dustinedwards/site-runtime/sign-in";
import { canOfferPasskey } from "@dustinedwards/site-runtime/sign-in-client";
import { useEffect, useState } from "react";
import { Form, redirect } from "react-router";
import { AuthShell } from "~/components/auth-shell";
import { cloudflareContext } from "~/context";
import { authClient, signInAgainIfStale } from "~/lib/auth-client";
import { getAuth } from "~/lib/auth.server";
import type { Route } from "./+types/passkey-offer";
import { noindexPageMeta } from "~/lib/seo";
import { nextFrom, signInFrom } from "~/lib/sign-in-path";

export function meta() {
  return noindexPageMeta("Create a passkey | Foxing");
}

async function signedIn({ context, request }: Route.LoaderArgs | Route.ActionArgs) {
  const { env } = context.get(cloudflareContext);
  const next = nextFrom(request) ?? "/me";
  const auth = await getAuth(env);
  const session = await auth.api.getSession(sessionLookup(request));
  if (!session?.user) throw redirect(signInFrom(request));
  return { env, auth, next, userId: session.user.id };
}

export async function loader(args: Route.LoaderArgs) {
  const { env, auth, next, userId } = await signedIn(args);
  const passkeys = await auth.api.listPasskeys({ headers: args.request.headers });
  if (!(await shouldOfferPasskey(env.DB, userId, passkeys))) throw redirect(next);
  return { next };
}

export async function action(args: Route.ActionArgs) {
  const { env, next, userId } = await signedIn(args);
  await dismissPasskeyOffer(env.DB, userId, { request: args.request });
  throw redirect(next);
}

export default function PasskeyOffer({ loaderData }: Route.ComponentProps) {
  const { next } = loaderData;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void canOfferPasskey().then((can) => {
      if (!can) window.location.replace(next);
    });
  }, [next]);

  const createPasskey = async () => {
    setPending(true);
    setError(null);
    // A browser that throws (the prompt dismissed, no authenticator) must not leave both buttons disabled.
    const res = await authClient.passkey
      .addPasskey()
      .catch(() => ({ error: { message: "The passkey was not saved." } }));
    if (signInAgainIfStale(res?.error)) return;
    setPending(false);
    if (res?.error) {
      setError("The passkey was not saved. Try again, or skip it for now.");
      return;
    }
    window.location.assign(next);
  };

  return (
    <AuthShell title="You're signed in" subtitle="Skip the email next time.">
      <div className="cap-stack">
        {error ? (
          <p role="alert" className="cap-text" data-size="small" data-tone="crit" data-face="ui">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          disabled={pending}
          className="cap-btn cap-full"
          data-variant="primary"
          data-size="lg"
          onClick={() => void createPasskey()}
        >
          {pending ? "Waiting for your device..." : "Create a passkey"}
        </button>
        <Form method="post" className="cap-text fx-ui-dim" data-align="center">
          <button type="submit" className="cap-btn" data-variant="ghost" disabled={pending}>
            Not now
          </button>
        </Form>
      </div>
    </AuthShell>
  );
}

export const handle = { hydrate: true };
