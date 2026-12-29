// SEO helpers emitted through React Router's meta(). Canonical, OG and JSON-LD URLs always name https://foxing.app, never
// the request's origin: a local run or any other host must not claim to be the page. The JSON-LD builders are Prelum's.
import {
  SERP_DESCRIPTION,
  absoluteUrl as prelumAbsoluteUrl,
  defineHead,
  serpWidth,
} from "@drdustinedwards/site-helpers/head";
import {
  article,
  organization,
  pageImage,
  thing,
  website,
} from "@drdustinedwards/site-helpers/schema";
import { pageHref } from "capsomer/behavior/pagination";
import type { MetaDescriptor } from "react-router";
import { COVER_SIZE } from "./images";
import { COVER_ORIGIN, SITE_ORIGIN } from "./origins";

export const SITE_NAME = "Foxing";
const DEFAULT_DESCRIPTION =
  "Foxing is a home for readers: find your next book, read the classics, track what you finish, and follow friends.";

export function absoluteUrl(path: string): string {
  return prelumAbsoluteUrl(SITE_ORIGIN, path);
}

/** A journal tag's page; tags are free text, so the segment is encoded. */
export function journalTagPath(tag: string): string {
  return `/journal/tag/${encodeURIComponent(tag)}`;
}

export function journalSeriesPath(series: string): string {
  return `/journal/series/${encodeURIComponent(series)}`;
}

/** Prelum's head builder with the site share card; a long title drops the suffix and is cut at a word for search. */
const head = defineHead({
  origin: SITE_ORIGIN,
  siteName: SITE_NAME,
  image: {
    url: "/og/site",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Foxing. Just Finish the Foxing Book. Public-domain books, a reader, and your shelves.",
  },
  suffix: ` | ${SITE_NAME}`,
  description: DEFAULT_DESCRIPTION,
  wholeHomeTitle: true,
  sections: { "/books": "Books", "/awards": "Awards", "/picks": "Picks", "/journal": "Journal" },
});

// A stored search title may already end in the site's name, which the head adds itself.
const OWN_SUFFIX = new RegExp(`\\s*\\|\\s*${SITE_NAME}\\s*$`);

// A period after an initial or a title ("P. G.", "Dr.") does not end a sentence.
const SENTENCE_END =
  /(?<!\b(?:[A-Z]|Dr|Mr|Mrs|Ms|St|Jr|Sr|Col|Gen|Capt|Rev|Prof|Sgt|Lt|Mt|Sir|vs))[.!?]["”’)]?(?=\s+["“‘(]?[\p{Lu}\p{N}]|\s*$)/gu;

const fitsSerp = (text: string) => serpWidth(text, SERP_DESCRIPTION.font) <= SERP_DESCRIPTION.px;

/** The first of `texts` that a search result can show uncut, whole or as its leading whole sentences; else the last one. */
export function searchDescription(...texts: string[]): string {
  for (const text of texts) {
    if (fitsSerp(text)) return text;
    const ends = [...text.matchAll(SENTENCE_END)].map((m) => m.index + m[0].length);
    const end = ends.filter((at) => fitsSerp(text.slice(0, at))).pop();
    if (end) return text.slice(0, end);
  }
  return texts.at(-1) ?? "";
}

type MetaInput = {
  title: string;
  description?: string;
  /** Used in search where not even the first sentence of `description` fits. */
  fallbackDescription?: string;
  pathname: string;
  image?: string | { url: string; width: number; height: number; type?: string };
  imageAlt?: string;
  type?: "website" | "article" | "book" | "profile";
  noindex?: boolean;
  canonical?: string;
  pageType?: string;
  breadcrumbs?: Array<{ name: string; path: string }>;
  /** Which page of a list this is: each names itself in its title and its canonical, never page 1, as Google's pagination guidance asks. */
  page?: number;
};

/** The Journal's own words under /journal/ (routes.ts): their addresses are lowercased, and no post may take one. */
export const JOURNAL_PAGES = ["archive", "tag", "series"];

/** The route's lowercase address for a requested one (`/About` canonicalises to `/about`); only the first segment (and a Journal page's word) is lowercased. */
function canonicalPathname(pathname: string): string {
  const parts = pathname.split("/");
  const lower =
    parts[1]?.toLowerCase() === "journal" && JOURNAL_PAGES.includes((parts[2] ?? "").toLowerCase())
      ? 3
      : 2;
  return [...parts.slice(0, lower).map((part) => part.toLowerCase()), ...parts.slice(lower)].join(
    "/",
  );
}

/** A post's canonical override is free text from Carrel; it reaches a `<link rel="canonical">` and a Prelum head that uses it unparsed. Only an absolute https URL with no credentials passes; anything else is dropped, so the page names its own address. */
export function safeCanonicalUrl(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username || url.password) return undefined;
  return url.href;
}

/** The full standard head from Prelum's defineHead; Prelum drops a trailing slash, so /x/ names /x as canonical. */
export function buildMeta({
  pathname,
  canonical,
  title,
  description = DEFAULT_DESCRIPTION,
  fallbackDescription,
  page = 1,
  ...rest
}: MetaInput): MetaDescriptor[] {
  const path = canonicalPathname(pathname);
  // The home page's title is the whole <title>, so it keeps the name it ends in.
  const name = path === "/" ? title : title.replace(OWN_SUFFIX, "");
  return head({
    ...rest,
    title: page > 1 ? `${name}, page ${page}` : name,
    description: searchDescription(
      description,
      ...(fallbackDescription ? [fallbackDescription] : []),
    ),
    // A share card has room for the whole text.
    socialDescription: description,
    canonical:
      safeCanonicalUrl(canonical) ?? (page > 1 ? absoluteUrl(pageHref(path, {}, page)) : undefined),
    path,
  });
}

export function noindexPageMeta(title: string): MetaDescriptor[] {
  return [{ title }, { name: "robots", content: "noindex" }];
}

const ORGANIZATION_ID = `${SITE_ORIGIN}/#organization`;

/** Foxing as an Organization on the home page, where Google reads its name and logo (the 512 px app icon). */
export function foxingOrganizationLd(): Record<string, unknown> {
  return organization({
    id: ORGANIZATION_ID,
    name: SITE_NAME,
    url: absoluteUrl("/"),
    description: DEFAULT_DESCRIPTION,
    logo: pageImage({ url: absoluteUrl("/icon-512.png"), width: 512, height: 512 }),
  });
}

/** The site on the home page, where Google reads the site name. No SearchAction: /search is kept from crawlers. */
export function websiteLd(): Record<string, unknown> {
  return website({
    origin: SITE_ORIGIN,
    name: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
    publisher: { "@id": ORGANIZATION_ID },
  });
}

export function journalLd(description: string): Record<string, unknown> {
  return thing("Blog", {
    "@id": `${absoluteUrl("/journal")}#blog`,
    name: "The Journal",
    url: absoluteUrl("/journal"),
    description,
    publisher: { "@id": ORGANIZATION_ID },
    isPartOf: { "@id": `${SITE_ORIGIN}/#website` },
  });
}

export function bookLd(book: {
  slug: string;
  title: string;
  author: string;
  authorSlug: string | null;
  description: string | null;
  coverUrl: string | null;
  publicationYear: number | null;
  yearLabel: string | null;
  isbn13: string | null;
  language: string | null;
  publisher: string | null;
}): Record<string, unknown> {
  return thing("Book", {
    name: book.title,
    url: absoluteUrl(`/books/${book.slug}`),
    author: {
      "@type": "Person",
      name: book.author,
      ...(book.authorSlug ? { url: absoluteUrl(`/authors/${book.authorSlug}`) } : {}),
    },
    description: book.description,
    image: book.coverUrl
      ? pageImage({
          url: book.coverUrl,
          ...(book.coverUrl.startsWith(`${COVER_ORIGIN}/`) ? COVER_SIZE : {}),
        })
      : undefined,
    // A labeled date is approximate or a span, which is no publication date to claim.
    datePublished:
      book.publicationYear && !book.yearLabel ? String(book.publicationYear) : undefined,
    isbn: book.isbn13,
    inLanguage: book.language,
    publisher: book.publisher ? { "@type": "Organization", name: book.publisher } : undefined,
  });
}

export function articleLd(post: {
  slug: string;
  title: string;
  excerpt: string | null;
  coverImageUrl: string | null;
  articleImages?: Array<{ url: string; width: number; height: number; creditText?: string }>;
  publishedAt: Date | null;
  updatedAt: Date | null;
  author?: string | null;
}): Record<string, unknown> {
  return article({
    url: absoluteUrl(`/journal/${post.slug}`),
    headline: post.title,
    description: post.excerpt,
    image: post.articleImages?.length
      ? post.articleImages
      : (post.coverImageUrl ?? absoluteUrl("/og/site")),
    published: post.publishedAt,
    modified: post.updatedAt,
    author: post.author
      ? { "@type": "Person", name: post.author }
      : { "@type": "Organization", name: SITE_NAME },
    publisher: { "@type": "Organization", name: SITE_NAME },
  });
}

/** Paths no crawler needs, in /robots.txt and /ai.txt alike: list sort and filter combinations multiply into near-duplicates. */
export const ROBOTS_DISALLOW = [
  // A bare "/me" is a prefix, which would close /media/ and every picture with it.
  "/me$",
  "/me/",
  "/onboarding",
  "/search",
  "/books?*era=",
  "/books?*length=",
  "/books?*sort=",
];
