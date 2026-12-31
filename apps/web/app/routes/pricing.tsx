import { money } from "@foxing/client/read-words";
import {
  BOOK_SHARE_PERCENT,
  LEADER_SHARE_PERCENT,
  PLUS_PRICING,
} from "@foxing/core/billing/config";
import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { FeatureList, GuideFooter, Prose, Section } from "~/components/guide-page";
import { Button, Container, PageHeader } from "~/components/ui";
import { MONEY_OPEN, WRITERS_OPEN } from "@foxing/client/not-open";
import { staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/pricing";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Pricing",
    description: "What Foxing costs, on one page.",
    pathname: location.pathname,
  });
}

/** The page that says what everything costs. Elsewhere a price shows only where someone is about to pay it, and in the /compare table. What is not open yet (NOT_OPEN) has no price here. */
export default function Pricing() {
  return (
    <PageShell>
      <Container className="cap-stack" data-gap="8">
        <PageHeader title="Pricing" />

        <div className="fx-plans">
          <section className="fx-block cap-stack" data-gap="5" id="reading">
            <h2 className="fx-head" data-size="block">
              Free
            </h2>
            <p className="fx-plan-price">$0</p>
            <FeatureList
              items={[
                "Every classic, and your own DRM-free ebooks, EPUB or Kindle",
                "Tracking, shelves, and your reading week",
                "Notes, friends, and book clubs",
                "Your Goodreads or StoryGraph list, imported",
              ]}
            />
            <Button to="/signup" className="fx-plan-go">
              Join free
            </Button>
          </section>

          <section className="fx-block fx-ink fx-plan-plus cap-stack" data-gap="5" id="plus">
            <h2 className="fx-head" data-size="block">
              Foxing Plus
            </h2>
            <p className="fx-plan-price">
              {money(PLUS_PRICING.monthlyCents, "usd")}
              <span> a month, or {money(PLUS_PRICING.annualCents, "usd")} a year</span>
            </p>
            <p>
              AI explains a hard sentence and reminds you who a character is. It never writes for
              you.
            </p>
            <p className="cap-text" data-size="small">
              Plus renews until you cancel, and sales tax is added where it applies. Refunds are in
              the{" "}
              <Link to="/terms#paid-plans" className="link">
                terms
              </Link>
              .
            </p>
            <div className="cap-cluster fx-plan-go" data-gap="4">
              <Button to="/settings" variant="primary">
                Get Plus
              </Button>
              <Link to="/features#plus" className="link">
                What Plus does
              </Link>
            </div>
          </section>
        </div>

        {MONEY_OPEN ? (
          <Section id="clubs" heading="Clubs: $0 to start">
            <Prose>
              A host can set a price for a club or for a seat in a read. You see it before you join,
              and the host keeps {LEADER_SHARE_PERCENT}% of what is left after the card fee.
            </Prose>
          </Section>
        ) : (
          <Section id="clubs" heading="Clubs: $0">
            <Prose>Start a club, or join one, and read together.</Prose>
          </Section>
        )}

        {WRITERS_OPEN ? (
          <Section id="writers" heading="Writers: $0 to publish">
            <Prose>
              A writer can offer a membership or sell a finished ebook, at a price the writer sets.
              Writers keep {BOOK_SHARE_PERCENT}% of an ebook sale and {LEADER_SHARE_PERCENT}% of a
              membership, after the card fee.
            </Prose>
          </Section>
        ) : null}

        <GuideFooter />
      </Container>
    </PageShell>
  );
}
