import { money } from "@foxing/client/read-words";
import {
  BOOK_SHARE_PERCENT,
  LEADER_SHARE_PERCENT,
  PLUS_PRICING,
  TRIAL_DAYS,
} from "@foxing/core/billing/config";
import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { FeatureList, GuideFooter, Prose, Section } from "~/components/guide-page";
import { Container, PageHeader } from "~/components/ui";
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

/** The page that says what everything costs. Elsewhere a price shows only where someone is about to pay it, and in the /compare table. What is not open yet (lib/features.ts) has no price here. */
export default function Pricing() {
  return (
    <PageShell>
      <Container className="measure-prose cap-stack" data-gap="8">
        <PageHeader title="Pricing" />

        <Section id="reading" heading="Reading: $0">
          <FeatureList
            items={[
              "Every classic, and your own DRM-free ebooks, EPUB or Kindle",
              "Tracking, shelves, and your reading week",
              "Notes, friends, and book clubs",
              "Your Goodreads or StoryGraph list, imported",
            ]}
          />
        </Section>

        <Section
          id="plus"
          heading={`Foxing Plus: ${money(PLUS_PRICING.monthlyCents, "usd")} a month`}
        >
          <Prose>
            Or {money(PLUS_PRICING.annualCents, "usd")} a year. The first {TRIAL_DAYS} days of your
            first subscription cost nothing. AI that explains the hard sentence and who that cousin
            is again. It never writes for you.{" "}
            <Link to="/features#plus" className="link">
              What Plus does
            </Link>
          </Prose>
          <Prose>
            Plus renews until you cancel, and sales tax is added where it applies. The{" "}
            <Link to="/terms#paid-plans" className="link">
              terms
            </Link>{" "}
            say when you can have your money back.
          </Prose>
        </Section>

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
