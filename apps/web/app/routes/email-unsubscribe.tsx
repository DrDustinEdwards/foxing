// Where a notification email's unsubscribe link opens. A mail scanner may follow the link, so the GET only shows a button; its POST
// (or the same button pressed again to undo) changes the one category named in the signed token. No sign-in is needed.
import { NOTIFICATION_LABELS } from "@foxing/client";
import { createDb, push } from "@foxing/core";
import { ButtonLink } from "capsomer/react/link";
import { AuthShell, ConfirmButtonForm } from "~/components/auth-shell";
import { cloudflareContext } from "~/context";
import { linkPageHeaders } from "~/lib/link-confirm.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/email-unsubscribe";

export function meta() {
  return noindexPageMeta("Unsubscribe | Foxing");
}

export const headers = linkPageHeaders;

async function linked(env: Env, request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  return env.EMAIL_LINK_SECRET ? push.readUnsubscribeToken(env.EMAIL_LINK_SECRET, token) : null;
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const found = await linked(context.get(cloudflareContext).env, request);
  return { category: found?.category ?? null };
}

export async function action({ context, request }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext);
  const found = await linked(env, request);
  if (!found) return { stopped: null };
  // The second press, on the page that says they stopped, turns them back on.
  const stopped = (await request.formData()).get("undo") !== "1";
  const changed = await push.setEmailCategory(
    createDb(env.DB),
    found.userId,
    found.category,
    !stopped,
  );
  return { stopped: changed ? stopped : null };
}

export default function EmailUnsubscribe({ loaderData, actionData }: Route.ComponentProps) {
  const { category } = loaderData;
  if (!category || actionData?.stopped === null)
    return (
      <AuthShell
        title="This link no longer works"
        subtitle="Open it straight from the email, or change what Foxing emails you in Settings."
      >
        <ButtonLink to="/settings" block variant="primary" size="lg">
          Go to Settings
        </ButtonLink>
      </AuthShell>
    );

  const about = NOTIFICATION_LABELS[category].replace(/^(?!Foxing)./, (c) => c.toLowerCase());
  if (actionData?.stopped)
    return (
      <AuthShell
        title="Emails stopped"
        subtitle={`Foxing will not email you about ${about}. Alerts on your phone and in Foxing are unchanged, and a problem with a payment or a canceled read is still emailed.`}
      >
        <form method="post">
          <input type="hidden" name="undo" value="1" />
          <button type="submit" className="cap-btn cap-full" data-size="lg">
            Turn them back on
          </button>
        </form>
      </AuthShell>
    );

  return (
    <AuthShell
      title={actionData ? "Emails are back on" : "Stop these emails?"}
      subtitle={
        actionData
          ? `Foxing will email you about ${about} again.`
          : `Foxing will stop emailing you about ${about}.`
      }
    >
      <ConfirmButtonForm label="Stop these emails" />
    </AuthShell>
  );
}

export const handle = { privatePage: true };
