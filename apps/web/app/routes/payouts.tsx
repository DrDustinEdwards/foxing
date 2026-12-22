// A leader's money: the one-time "18 or over", Stripe's form that lets Foxing pay them, and what has been and will be paid out.
import {
  useConfirmAdult,
  useLeaderAccount,
  useLeaderDashboard,
  useLeaderOnboarding,
  useLeaderPayouts,
} from "@foxing/client";
import { Time } from "capsomer/react/time";
import { useState } from "react";
import { PageShell } from "~/components/page-shell";
import { Container, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { money } from "~/lib/read-form";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/payouts";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { profile } = await requireProfile(context.get(cloudflareContext).env, request);
  // Stripe sends the leader back with ?stripe=refresh when its link ran out before they finished.
  const expired = new URL(request.url).searchParams.get("stripe") === "refresh";
  return { adult: !!profile.adultConfirmedAt, expired };
}

export function meta() {
  return noindexPageMeta("Payouts | Foxing");
}

const STATUS = {
  none: "Not set up yet.",
  incomplete: "Stripe is not ready to pay you yet. Continue to see if it needs anything.",
  enabled: "Set up. Stripe can pay you.",
  restricted: "Stripe has paused payouts until you give it what it asks for.",
};

const PAID: Record<string, string> = {
  pending: "on its way",
  in_transit: "on its way",
  paid: "paid",
  failed: "failed",
  canceled: "canceled",
};

function Paid() {
  const list = useLeaderPayouts();
  const pages = list.data?.pages ?? [];
  const payouts = pages.flatMap((p) => p.payouts);
  if (list.isPending) return null;
  if (list.isLoadingError) return <FormError error="Your payouts did not load. Reload the page." />;
  const { currency, balanceCents } = pages[0];
  return (
    <section className="cap-stack" data-gap="3">
      <h2 className="cap-title" data-size="4">
        Paid out
      </h2>
      <p className="cap-text">
        {money(balanceCents, currency)} is available to pay out. Foxing pays you at most once a
        month, as soon as $25 or more is available. Your share of a refunded seat is held back until
        Stripe has taken it back.
      </p>
      {payouts.length === 0 ? (
        <p className="cap-text" data-tone="dim">
          Nothing has been paid out yet.
        </p>
      ) : (
        <ul className="cap-stack" data-gap="2">
          {payouts.map((p) => (
            <li key={p.id} className="cap-spread fx-lead-chapter" data-gap="4">
              <span className="cap-text">{money(p.amountCents, currency)}</span>
              <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                {PAID[p.status] ?? p.status} · <Time at={p.arrivesAt} format="date" />
              </span>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage ? (
        <div>
          <button
            type="button"
            className="cap-btn"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            Show more
          </button>
        </div>
      ) : null}
    </section>
  );
}

export default function Payouts({ loaderData }: Route.ComponentProps) {
  const [adult, setAdult] = useState(loaderData.adult);
  const confirmAdult = useConfirmAdult();
  const account = useLeaderAccount();
  const onboarding = useLeaderOnboarding();
  const dashboard = useLeaderDashboard();
  const status = account.data?.status;

  /** Stripe's own page, in this tab: it sends the leader back here when they are done. */
  async function go(link: typeof onboarding) {
    const made = await link.run();
    if (made) window.location.assign(made.url);
  }

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="3">
          <h1 className="cap-title" data-size="1">
            Payouts
          </h1>
          <p className="cap-text" data-tone="muted">
            When readers pay for a seat in a read you lead, you keep 85% of what is left after the
            card fee. Stripe holds your bank details; Foxing never sees them.
          </p>
        </div>

        {adult ? null : (
          <section className="cap-card cap-stack" data-gap="3">
            <p className="cap-text">Taking payment needs you to be 18 or over.</p>
            <div>
              <button
                type="button"
                className="cap-btn"
                disabled={confirmAdult.pending}
                onClick={() => void confirmAdult.run().then((done) => done && setAdult(true))}
              >
                I am 18 or over
              </button>
            </div>
            <FormError error={confirmAdult.error} />
          </section>
        )}

        <section className="cap-stack" data-gap="3">
          {loaderData.expired && status !== "enabled" ? (
            <p className="cap-text">Stripe's link ran out. Continue to get a new one.</p>
          ) : null}
          <p className="cap-text" role="status">
            {account.isPending
              ? "Loading..."
              : !status
                ? "Your payout account did not load. Reload the page."
                : STATUS[status]}
          </p>
          {status && adult ? (
            <div className="cap-cluster" data-gap="3">
              {status === "enabled" ? null : (
                <button
                  type="button"
                  className="cap-btn"
                  data-variant="primary"
                  disabled={onboarding.pending}
                  onClick={() => void go(onboarding)}
                >
                  {status === "none" ? "Set up payouts" : "Continue with Stripe"}
                </button>
              )}
              {status === "none" ? null : (
                <button
                  type="button"
                  className="cap-btn"
                  disabled={dashboard.pending}
                  onClick={() => void go(dashboard)}
                >
                  Open my Stripe page
                </button>
              )}
            </div>
          ) : null}
          <FormError error={onboarding.error ?? dashboard.error} />
        </section>

        {status && status !== "none" ? <Paid /> : null}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
