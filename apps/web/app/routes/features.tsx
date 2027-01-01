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
/** One picture of the site for each tab: the page itself as a reader sees it (public/features), with its size and what it shows. */
const PICTURES: Record<string, { width: number; height: number; alt: string }> = {
  read: {
    width: 1200,
    height: 833,
    alt: "The reader open on the first chapter of Pride and Prejudice, with three minutes left in the chapter.",
  },
  find: {
    width: 1200,
    height: 620,
    alt: "A shelf of books to finish in a weekend, each with how long it takes to read.",
  },
  track: {
    width: 1200,
    height: 714,
    alt: "Reading activity for a year, week by week, with a six day streak.",
  },
  together: {
    width: 1144,
    height: 1300,
    alt: "A passage from Persuasion with a friend's note beside it, and bars for each chapter showing eight of twenty-four read.",
  },
  account: {
    width: 840,
    height: 700,
    alt: "The sign-in page, with a button to sign in with a passkey.",
  },
  plus: {
    width: 1200,
    height: 998,
    alt: "A hard sentence from Pride and Prejudice put in plain English, and a question about a character answered as of chapter 10.",
  },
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
        {TABS.map((s, i) => (
          <Fragment key={s.id}>
            <a href={`#${s.id}`} className="fx-tab">
              {s.label}
            </a>
            <section id={s.id} className="cap-stack fx-tab-panel" data-gap="5">
              <h2 className="cap-sr-only">{s.heading}</h2>
              <FeatureList items={s.items} />
              <img
                src={`/features/${s.id}.avif`}
                alt={PICTURES[s.id]?.alt ?? ""}
                width={PICTURES[s.id]?.width}
                height={PICTURES[s.id]?.height}
                className="fx-tab-picture"
                // Only the open tab's picture is fetched: a closed panel is not drawn.
                loading={i === 0 ? "eager" : "lazy"}
                decoding="async"
              />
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
