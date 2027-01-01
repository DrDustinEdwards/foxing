import { Link } from "capsomer/react/link";
import { FeatureList, GuidePage, Prose, Section } from "~/components/guide-page";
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
    <GuidePage
      title="What Foxing does"
      anchors={[...FEATURE_SECTIONS, PLUS].map((s) => ({ href: `#${s.id}`, label: s.label }))}
    >
      {FEATURE_SECTIONS.map((s) => (
        <Section key={s.id} id={s.id} heading={s.heading}>
          <FeatureList lead items={s.items.filter((f) => f.lead).map((f) => f.text)} />
        </Section>
      ))}

      <Section id={PLUS.id} heading="Foxing Plus: AI that helps, never replaces">
        <Prose>
          It knows only what you have read.{" "}
          <Link to="/pricing" className="link">
            See pricing
          </Link>
        </Prose>
        <FeatureList lead items={PLUS_FEATURES} />
      </Section>

      <section className="cap-stack fx-feature-more" data-gap="5">
        <h2 className="fx-guide-title">Everything else</h2>
        <FeatureList
          items={FEATURE_SECTIONS.flatMap((s) => s.items)
            .filter((f) => !f.lead)
            .map((f) => f.text)}
        />
      </section>
    </GuidePage>
  );
}
