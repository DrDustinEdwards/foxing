import { Link } from "capsomer/react/link";
import { Fragment } from "react";
import { FeatureList, GuidePage, Prose } from "~/components/guide-page";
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

const PLUS = {
  id: "plus",
  label: "Plus",
  heading: "Foxing Plus: AI that helps, never replaces",
  items: PLUS_FEATURES,
};
const TABS = [...FEATURE_SECTIONS.map((s) => ({ ...s, items: s.items.map((f) => f.text) })), PLUS];

/**
 * One section at a time, chosen by its tab. The tabs are links to the sections and the open one is the page's target, so
 * it works without script, a link to /features#plus opens Plus, and Back returns to the last tab.
 */
export default function Features() {
  return (
    <GuidePage title="What Foxing does">
      <div className="fx-tabs">
        {TABS.map((s) => (
          <Fragment key={s.id}>
            <a href={`#${s.id}`} className="fx-tab">
              {s.label}
            </a>
            <section id={s.id} className="cap-stack fx-tab-panel" data-gap="5">
              <h2 className="fx-guide-title">{s.heading}</h2>
              <FeatureList items={s.items} />
              {s.id === PLUS.id ? (
                <Prose>
                  It knows only what you have read.{" "}
                  <Link to="/pricing" className="link">
                    See pricing
                  </Link>
                </Prose>
              ) : null}
            </section>
          </Fragment>
        ))}
      </div>
    </GuidePage>
  );
}
