// Find next book (auth-gated, noindex): free readers get data-driven picks, Plus readers AI reasons and a Refresh that replaces them (rate-limited in core).
import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { bookDate } from "@foxing/client/book-date";
import { AI_PICKS_CONSENT } from "@foxing/client/sharing";
import { useEffect, useState } from "react";
import { Link } from "capsomer/react/link";
import { Form, useFetcher } from "react-router";
import { BookStatusControl } from "~/components/book-status-control";
import { CoverImage } from "~/components/cover-image";
import { PageShell } from "~/components/page-shell";
import { Paywall } from "~/components/paywall";
import { Button, Container, EmptyState, PageHeader } from "~/components/ui";
import { billing, type Recommendation } from "@foxing/core";
import { requireProfile } from "~/lib/profile.server";
import { askRecommendations, loadRecommendations } from "~/lib/recommendations.server";
import type { Route } from "./+types/find-next-book";
import { noindexPageMeta } from "~/lib/seo";

export function meta() {
  return noindexPageMeta("Find your next book | Foxing");
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env, user } = await requireProfile(context, request);
  const picks = await loadRecommendations(env, user.id);
  const canUpgrade = !picks.isPlus && billing.stripeSettings(env) !== null;
  const hasAi = !!env.ANTHROPIC_API_KEY;
  return {
    recommendations: picks.recommendations,
    canUpgrade,
    canAsk: picks.canAsk && hasAi,
    // Only the AI's picks can be asked for again; the ranking of a reader's own shelves answers the same until the shelves change.
    canRefresh: (picks.canAsk || picks.aiPersonalized) && hasAi,
    consentRequired: picks.consentRequired && hasAi,
  };
}

// Only a POST asks the AI, so a prefetch, a reload or a link from another site cannot spend a reader's budget. The page sends one
// itself for a Plus reader with no picks kept; Refresh replaces the ones kept. A reader who has not agreed to AI help is shown that
// step first, as in the Ask panel, and `agree` is their yes.
export async function action({ context, request }: Route.ActionArgs) {
  const { env, user } = await requireProfile(context, request);
  const form = await request.formData();
  const agree = form.get("agree") === "1";
  await askRecommendations(env, user.id, { refresh: agree || form.get("refresh") === "1", agree });
  return { asked: true };
}

export default function FindNextBook({ loaderData }: Route.ComponentProps) {
  const { recommendations, canUpgrade, canAsk, canRefresh, consentRequired } = loaderData;
  const [paywallOpen, setPaywallOpen] = useState(false);
  const ask = useFetcher();
  // Once a visit: an answer that did not come is not asked for again until the reader presses Refresh.
  const wanted = canAsk && ask.state === "idle" && ask.data === undefined;
  useEffect(() => {
    if (wanted) void ask.submit({}, { method: "post" });
  }, [wanted, ask]);

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <PageHeader
          title="Find your next book"
          actions={
            canRefresh ? (
              <ask.Form method="post">
                <input type="hidden" name="refresh" value="1" />
                <Button type="submit" variant="secondary" className="cap-keep">
                  Refresh
                </Button>
              </ask.Form>
            ) : null
          }
        />

        {canUpgrade ? (
          <div className="py-3 cap-cluster fx-find-next-book-card">
            <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
              Plus explains why each book suits you.
            </p>
            <button
              type="button"
              onClick={() => setPaywallOpen(true)}
              className="cap-keep fx-text-btn"
            >
              See Plus
            </button>
          </div>
        ) : null}

        {consentRequired ? (
          <Form method="post" className="cap-stack" data-gap="2">
            <input type="hidden" name="agree" value="1" />
            <p className="cap-text" data-size="small" data-face="ui">
              {AI_PICKS_CONSENT}
            </p>
            <div>
              <Button type="submit">Agree and continue</Button>
            </div>
          </Form>
        ) : null}

        {ask.state === "idle" ? null : (
          <p className="cap-text" data-size="small" data-tone="muted" data-face="ui" role="status">
            Choosing books for you...
          </p>
        )}

        {recommendations.length === 0 ? (
          <EmptyState title="No recommendations yet." />
        ) : (
          <div className="fx-grid-2 fx-find-next-book-grid">
            {recommendations.map((rec) => (
              <RecCard key={rec.bookId} rec={rec} />
            ))}
          </div>
        )}
      </Container>
      {canUpgrade ? <Paywall open={paywallOpen} onClose={() => setPaywallOpen(false)} /> : null}
    </PageShell>
  );
}

function RecCard({ rec }: { rec: Recommendation }) {
  return (
    <div className="cap-card cap-stack fx-find-next-book-card-2" data-gap="5">
      <Link to={`/books/${rec.slug}`} className="block">
        <CoverImage
          src={rec.coverUrl}
          alt={`${rec.title} by ${rec.author}`}
          fallbackLabel={rec.title}
          sizes="(min-width: 64rem) 200px, (min-width: 40rem) 30vw, 45vw"
        />
      </Link>
      <div className="cap-stack fx-find-next-book-stack" data-gap="3">
        <div className="cap-stack" data-gap="2">
          <Link to={`/books/${rec.slug}`} className="group">
            <h2 className="fx-item-title">{rec.title}</h2>
          </Link>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {rec.author}
            {bookDate(rec) ? <span> &middot; {bookDate(rec)}</span> : null}
          </p>
        </div>
        <p className="fx-ui-small fx-find-next-book-text" data-testid="rec-reason">
          {rec.reason}
        </p>
        <div className="fx-find-next-book-box">
          <BookStatusControl
            book={{
              id: rec.bookId,
              slug: rec.slug,
              title: rec.title,
              author: rec.author,
              coverUrl: rec.coverUrl,
            }}
            currentStatus={null}
            signedIn
            loginHref={SIGN_IN_PATH}
          />
        </div>
      </div>
    </div>
  );
}

export const handle = { hydrate: true };
