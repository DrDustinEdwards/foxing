import { money } from "@foxing/client/read-words";
import { PLUS_PRICING, TRIAL_DAYS } from "@foxing/core/billing/config";
import { PageShell } from "~/components/page-shell";
import { FeatureList, GuideFooter, GuideNav, Prose, Section } from "~/components/guide-page";
import { Container, PageHeader } from "~/components/ui";
import { FEATURE_SECTIONS, PLUS_FEATURES } from "~/lib/features";
import { staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/features";

export const headers = staticPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "What Foxing does",
    description: "Read, track, and talk about books on Foxing. Everything here works today.",
    pathname: location.pathname,
  });
}

const PLUS = { id: "plus", label: "Plus" };

export default function Features() {
  return (
    <PageShell>
      <Container className="measure-prose cap-stack" data-gap="8">
        <PageHeader title="What Foxing does" />

        <GuideNav
          anchors={[...FEATURE_SECTIONS, PLUS].map((s) => ({ href: `#${s.id}`, label: s.label }))}
        />

        {FEATURE_SECTIONS.map((s) => (
          <Section key={s.id} id={s.id} heading={s.heading}>
            <FeatureList items={s.items.map((f) => f.text)} />
          </Section>
        ))}

        <Section id={PLUS.id} heading="Foxing Plus: AI that helps, never replaces">
          <Prose>
            {money(PLUS_PRICING.monthlyCents, "usd")} a month or{" "}
            {money(PLUS_PRICING.annualCents, "usd")} a year, with {TRIAL_DAYS} days free. It knows
            only what you have read.
          </Prose>
          <FeatureList items={PLUS_FEATURES} />
        </Section>

        <Prose>iPhone and Android apps are on the way.</Prose>

        <GuideFooter />
      </Container>
    </PageShell>
  );
}
