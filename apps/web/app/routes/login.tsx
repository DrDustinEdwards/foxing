import { PRIVATE_PAGE_HEADERS } from "@dustinedwards/site-runtime/edge-cache";
import { useSearchParams } from "react-router";
import {
  AuthDivider,
  AuthLink,
  AuthShell,
  signInErrorMessage,
  signInReason,
} from "~/components/auth-shell";
import { MagicLinkForm } from "~/components/email-sign-in";
import { PasskeyButton, SocialButtons } from "~/components/sign-in-buttons";
import type { Route } from "./+types/login";
import { signInPage } from "~/lib/sign-in-page.server";
import { noindexPageMeta } from "~/lib/seo";

export const headers = () => PRIVATE_PAGE_HEADERS;

export function meta() {
  return noindexPageMeta("Sign in to Foxing");
}

export const loader = (args: Route.LoaderArgs) => signInPage(args);

export default function Login({ loaderData }: Route.ComponentProps) {
  const { methods, next, via } = loaderData;
  const [params] = useSearchParams();
  const error = signInErrorMessage(params.get("error"));

  return (
    <AuthShell
      title="Sign in"
      terms
      subtitle={next ? `Sign in ${signInReason(next) ?? "to go on"}.` : undefined}
      footer={
        <>
          New to Foxing?{" "}
          <AuthLink to={next ? `/signup?${new URLSearchParams({ next })}` : "/signup"}>
            Create an account
          </AuthLink>
        </>
      }
    >
      <div className="cap-stack" data-gap="5">
        {error ? (
          <p role="alert" className="fx-login-text-2">
            {error}
          </p>
        ) : null}
        <div className="cap-stack">
          <PasskeyButton redirectTo={next ?? undefined} />
          <SocialButtons methods={methods} next={next ?? undefined} />
          <AuthDivider />
          <MagicLinkForm
            turnstileSiteKey={methods.turnstileSiteKey}
            next={next ?? undefined}
            via={via}
          />
        </div>
      </div>
    </AuthShell>
  );
}

export const handle = { hydrate: true, privatePage: true };
