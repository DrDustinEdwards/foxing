import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import { PRIVATE_PAGE_HEADERS } from "@dustinedwards/site-runtime/edge-cache";
import { signInMethods } from "@dustinedwards/site-runtime/sign-in";
import { AuthDivider, AuthLink, AuthShell } from "~/components/auth-shell";
import { MagicLinkForm } from "~/components/email-sign-in";
import { SocialButtons } from "~/components/sign-in-buttons";
import { cloudflareContext } from "~/context";
import type { Route } from "./+types/signup";
import { nextFrom } from "~/lib/sign-in-path";
import { noindexPageMeta } from "~/lib/seo";

export const headers = () => PRIVATE_PAGE_HEADERS;

export function meta() {
  return noindexPageMeta("Create your Foxing account");
}

export function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  return { methods: signInMethods(env, { social: true }), next: nextFrom(request) };
}

export default function Signup({ loaderData }: Route.ComponentProps) {
  const { methods, next } = loaderData;
  return (
    <AuthShell
      title="Create your account"
      terms
      footer={
        <>
          Already have an account? <AuthLink to={signInHref(next)}>Sign in</AuthLink>
        </>
      }
    >
      <div className="cap-stack">
        <SocialButtons methods={methods} next={next ?? undefined} />
        {methods.google || methods.apple ? <AuthDivider /> : null}
        <MagicLinkForm turnstileSiteKey={methods.turnstileSiteKey} next={next ?? undefined} />
      </div>
    </AuthShell>
  );
}

export const handle = { hydrate: true, privatePage: true };
