import { Fragment } from "react";
import { FeatureList, GuideFooter, GuidePage } from "~/components/guide-page";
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
  items: [...PLUS_FEATURES, "It knows only what you have read"].map((text, i) => ({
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
/** Each tab's picture, a long screen of the site that runs off the foot of its frame: what it shows. */
const PICTURES: Record<string, string> = {
  read: "The reader open on the first chapter of Pride and Prejudice, with one minute left in the chapter.",
  find: "Books in the catalog as their cover paintings, each with its title, author, and year.",
  track:
    "Reading numbers: a six day streak, 40 books finished, 18,940 pages read, 412 highlights, 58 notes, and 96 words looked up.",
  together:
    "A passage from chapter 7 of Persuasion with one sentence highlighted, a friend's note about it, and bars for each chapter showing eight of twenty-four read.",
  account: "Notification settings: an alert switch and an email switch for each kind of message.",
  plus: "A hard sentence from Pride and Prejudice put in plain English, and a question about a character answered as of chapter 10.",
};
/** A tab's lines in their groups of like things: a line that names a group starts it. */
const grouped = (items: { text: string; group?: string }[]) =>
  items.reduce<{ name?: string; items: string[] }[]>((groups, f) => {
    if (f.group || groups.length === 0) groups.push({ name: f.group, items: [] });
    groups.at(-1)?.items.push(f.text);
    return groups;
  }, []);

/**
 * Where a tab's groups divide on a wide screen: the first ones stand left and the rest under the picture at the right. The
 * picture's frame takes whatever height is left over, so the left side must be the taller: the fewest groups that outweigh
 * the rest and the least frame (about eight lines). A group weighs its lines and its name.
 */
function cut(groups: { items: string[] }[]) {
  const weight = (from: number, to: number) =>
    groups.slice(from, to).reduce((sum, g) => sum + g.items.length * 1.4 + 2.5, 0);
  const at = groups.findIndex((_, k) => weight(0, k + 1) >= weight(k + 1, groups.length) + 8);
  return at < 0 ? groups.length : at + 1;
}

const TABS = [
  ...FEATURE_SECTIONS.map((s) => ({ ...s, groups: grouped(s.items) })),
  { ...PLUS, groups: grouped(PLUS.items) },
].map((s) => ({ ...s, cut: cut(s.groups) }));

/** One group of like lines under its name, on the tint of its place in the tab. */
const group = (g: { name?: string; items: string[] }, n: number) => (
  <div
    key={g.items[0]}
    className="cap-stack fx-tab-group"
    data-gap="4"
    data-tint={g.name ? n + 1 : undefined}
  >
    {g.name ? <h3>{g.name}</h3> : null}
    <FeatureList items={g.items} />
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
        {TABS.map((s) => (
          <Fragment key={s.id}>
            <a href={`#${s.id}`} className="fx-tab">
              {s.label}
            </a>
            <section
              id={s.id}
              className="cap-stack fx-tab-panel"
              data-gap="5"
              data-few={s.items.length <= 5 || undefined}
            >
              <h2 className="cap-sr-only">{s.heading}</h2>
              <div className="fx-tab-side">{s.groups.slice(0, s.cut).map(group)}</div>
              <div className="fx-tab-side">
                <div className="fx-tab-picture">
                  <img
                    src={`/features/${s.id}.avif`}
                    alt={PICTURES[s.id] ?? ""}
                    width={1200}
                    height={1500}
                    // Lazy on every tab, the first too: a picture in a closed panel is then never fetched.
                    loading="lazy"
                    decoding="async"
                  />
                </div>
                {s.groups.slice(s.cut).map((g, n) => group(g, s.cut + n))}
              </div>
              <GuideFooter {...NEXT[s.id]} />
            </section>
          </Fragment>
        ))}
      </div>
    </GuidePage>
  );
}
