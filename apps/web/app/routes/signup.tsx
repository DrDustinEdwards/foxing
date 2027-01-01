import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import { PRIVATE_PAGE_HEADERS } from "@dustinedwards/site-runtime/edge-cache";
import { AuthDivider, AuthLink, AuthShell, signInReason } from "~/components/auth-shell";
import { MagicLinkForm } from "~/components/email-sign-in";
import { SocialButtons } from "~/components/sign-in-buttons";
import type { Route } from "./+types/signup";
import { signInPage } from "~/lib/sign-in-page.server";
import { noindexPageMeta } from "~/lib/seo";

export const headers = () => PRIVATE_PAGE_HEADERS;

export function meta() {
  return noindexPageMeta("Create your Foxing account");
}

export const loader = (args: Route.LoaderArgs) => signInPage(args);

export default function Signup({ loaderData }: Route.ComponentProps) {
  const { methods, next, via } = loaderData;
  return (
    <AuthShell
      title="Join Foxing"
      subtitle={`Create a free account ${signInReason(next) ?? "to keep your place"}.`}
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
        <MagicLinkForm
          turnstileSiteKey={methods.turnstileSiteKey}
          next={next ?? undefined}
          via={via}
          label="Email me a link to finish"
        />
      </div>
    </AuthShell>
  );
}

export const handle = { hydrate: true, privatePage: true };
