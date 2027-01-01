import { Fragment } from "react";
import { FeatureList, GuideFooter, GuidePage, Prose } from "~/components/guide-page";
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
  items: PLUS_FEATURES.map((text, i) => ({
    text,
    group: i === 0 ? "AI that helps, never replaces" : undefined,
  })),
};
/** Where each tab leads: the step that fits what the tab is about. */
const NEXT: Record<string, { label: string; to: string }> = {
  read: { label: "Start reading", to: "/books" },
  find: { label: "Browse the books", to: "/books" },
  track: { label: "Bring your Goodreads list", to: "/import" },
  together: { label: "See book clubs", to: "/clubs" },
  account: { label: "Join free", to: "/signup" },
  plus: { label: "See pricing", to: "/pricing" },
};
/** What each tab's picture shows: the page itself as a reader sees it (public/features, all 1200 by 900). */
/** Each tab's picture: what it shows, and its size in pixels. */
const PICTURES: Record<string, { alt: string; width: number; height: number }> = {
  read: {
    alt: "The reader open on the first chapter of Pride and Prejudice, with three minutes left in the chapter.",
    width: 1200,
    height: 900,
  },
  find: {
    alt: "A shelf of books to finish in a weekend, each with how long it takes to read.",
    width: 1200,
    height: 900,
  },
  track: {
    alt: "Reading numbers: a six day streak, 40 books finished, 18,940 pages read, 412 highlights, 58 notes, and 96 words looked up.",
    width: 1200,
    height: 1281,
  },
  together: {
    alt: "A passage from chapter 7 of Persuasion with one sentence highlighted, and a friend's note about it underneath.",
    width: 1188,
    height: 1074,
  },
  account: {
    alt: "Notification settings: an alert switch and an email switch for your reads, club replies, and club meetings.",
    width: 1200,
    height: 735,
  },
  plus: {
    alt: "A hard sentence from Pride and Prejudice, and the same sentence in plain English under it.",
    width: 1200,
    height: 1004,
  },
};
/** A tab's lines in their groups of like things: a line that names a group starts it. */
const grouped = (items: { text: string; group?: string }[]) =>
  items.reduce<{ name?: string; items: string[] }[]>((groups, f) => {
    if (f.group || groups.length === 0) groups.push({ name: f.group, items: [] });
    groups.at(-1)?.items.push(f.text);
    return groups;
  }, []);

/**
 * Where a tab's groups divide on a wide screen: the first ones stand left and the rest under the picture at the right, at the
 * cut that leaves the two columns nearest one height. A group weighs its lines and its name; the picture, about twelve lines.
 */
function cut(groups: { items: string[] }[]) {
  const weight = (from: number, to: number) =>
    groups.slice(from, to).reduce((sum, g) => sum + g.items.length * 1.4 + 2.5, 0);
  const uneven = (k: number) => Math.abs(weight(0, k) - 12 - weight(k, groups.length));
  return groups.reduce((best, _, i) => (uneven(i + 1) < uneven(best) ? i + 1 : best), 1);
}

const TABS = [
  ...FEATURE_SECTIONS.map((s) => ({ ...s, groups: grouped(s.items) })),
  { ...PLUS, groups: grouped(PLUS.items) },
].map((s) => ({ ...s, cut: cut(s.groups) }));

/** How a tab ends: its own step, and on Plus the promise first. */
const ending = (id: string) => (
  <>
    {id === PLUS.id ? <Prose>It knows only what you have read.</Prose> : null}
    <GuideFooter {...NEXT[id]} />
  </>
);

/** One group of like lines under its name, on the tint of its place in the tab. The tab's last group ends with its way in. */
const group = (g: { name?: string; items: string[] }, n: number, end?: React.ReactNode) => (
  <div
    key={g.items[0]}
    className="cap-stack fx-tab-group"
    data-gap="3"
    data-tint={g.name ? n + 1 : undefined}
  >
    {g.name ? <h3>{g.name}</h3> : null}
    <FeatureList items={g.items} />
    {end}
  </div>
);

/**
 * One section at a time, chosen by its tab. The tabs are links to the sections and the open one is the page's target, so
 * it works without script, a link to /features#plus opens Plus, and Back returns to the last tab.
 */
export default function Features() {
  return (
    <GuidePage title="What Foxing does" footer={false}>
      <div className="fx-tabs">
        {TABS.map((s, i) => (
          <Fragment key={s.id}>
            <a href={`#${s.id}`} className="fx-tab">
              {s.label}
            </a>
            <section id={s.id} className="cap-stack fx-tab-panel" data-gap="5">
              <h2 className="cap-sr-only">{s.heading}</h2>
              <div className="fx-tab-side">
                {s.groups
                  .slice(0, s.cut)
                  .map((g, n) => group(g, n, n === s.groups.length - 1 ? ending(s.id) : null))}
              </div>
              <div className="fx-tab-side">
                <picture className="fx-tab-picture">
                  {i === 0 ? (
                    <source media="(max-width: 39.99rem)" srcSet="/features/read-phone.avif" />
                  ) : null}
                  <img
                    src={`/features/${s.id}.avif`}
                    {...PICTURES[s.id]}
                    alt={PICTURES[s.id]?.alt ?? ""}
                    // Lazy on every tab, the first too: a picture in a closed panel is then never fetched.
                    loading="lazy"
                    decoding="async"
                  />
                </picture>
                {s.groups
                  .slice(s.cut)
                  .map((g, n) =>
                    group(g, s.cut + n, s.cut + n === s.groups.length - 1 ? ending(s.id) : null),
                  )}
              </div>
            </section>
          </Fragment>
        ))}
      </div>
    </GuidePage>
  );
}
