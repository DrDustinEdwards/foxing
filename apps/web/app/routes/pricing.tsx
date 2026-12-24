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
import { staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/pricing";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Pricing",
    description: "What Foxing costs: reading, Foxing Plus, clubs, and writers, on one page.",
    pathname: location.pathname,
  });
}

/** The one page that says what anything costs; every other page leaves prices to the moment someone pays. */
export default function Pricing() {
  return (
    <PageShell>
      <Container className="measure-prose cap-stack" data-gap="8">
        <PageHeader title="Pricing" />

        <Section id="reading" heading="Reading: $0">
          <FeatureList
            items={[
              "Every classic, and any ebook you own",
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
            Or {money(PLUS_PRICING.annualCents, "usd")} a year. The first {TRIAL_DAYS} days cost
            nothing. AI that explains the hard sentence and who that cousin is again. It never
            writes for you.{" "}
            <Link to="/features#plus" className="link">
              What Plus does
            </Link>
          </Prose>
        </Section>

        <Section id="clubs" heading="Clubs: $0 to start or join">
          <Prose>
            A host who leads a read can set a price for a seat. You see it before you join, and the
            host keeps {LEADER_SHARE_PERCENT}% of what is left after the card fee.
          </Prose>
        </Section>

        <Section id="writers" heading="Writers: $0 to publish">
          <Prose>
            A writer can offer a membership or sell a finished ebook, at a price the writer sets.
            Writers keep {BOOK_SHARE_PERCENT}% of an ebook sale and {LEADER_SHARE_PERCENT}% of a
            membership, after the card fee.
          </Prose>
        </Section>

        <GuideFooter />
      </Container>
    </PageShell>
  );
}
