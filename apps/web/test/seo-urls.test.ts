import { sitemapResponse } from "@drdustinedwards/site-helpers/sitemap";
import { describe, expect, it } from "vitest";
import {
  absoluteUrl,
  articleLd,
  bookLd,
  buildMeta,
  journalTagPath,
  safeCanonicalUrl,
} from "../app/lib/seo";
import { searchDescription } from "../app/lib/search-description";

// Journal tags are free text from posts. One tag with "&" made the whole sitemap invalid XML,
// and a space made a broken link.
describe("addresses in the sitemap and the head", () => {
  it("encode the tag as one path segment", () => {
    expect(journalTagPath("sci-fi")).toBe("/journal/tag/sci-fi");
    expect(journalTagPath("war & peace")).toBe("/journal/tag/war%20%26%20peace");
    expect(journalTagPath("a/b")).toBe("/journal/tag/a%2Fb");
  });

  it("give one canonical address whatever case was typed, and keep a tag's own case", () => {
    const canonical = (pathname: string) =>
      buildMeta({ title: "T", pathname }).find((m) => "tagName" in m && m.rel === "canonical");
    expect(canonical("/About")).toMatchObject({ href: "https://foxing.app/about" });
    expect(canonical("/Journal/Archive")).toMatchObject({
      href: "https://foxing.app/journal/archive",
    });
    expect(canonical("/Journal/tag/Gothic")).toMatchObject({
      href: "https://foxing.app/journal/tag/Gothic",
    });
  });

  it("show the site's picture for an article that has none", () => {
    const post = {
      slug: "a",
      title: "A",
      excerpt: null,
      coverImageUrl: null,
      publishedAt: null,
      updatedAt: null,
    };
    expect(articleLd(post).image).toBe("https://foxing.app/og/site");
  });

  it("are valid XML in the sitemap whatever the tag or the picture's address", async () => {
    const entry = {
      loc: absoluteUrl(journalTagPath("<b>&")),
      images: ["https://covers.foxing.app/a.jpg?w=1&h=2"],
    };
    const xml = await sitemapResponse([entry]).text();
    expect(xml).toContain("<loc>https://foxing.app/journal/tag/%3Cb%3E%26</loc>");
    expect(xml).toContain("https://covers.foxing.app/a.jpg?w=1&amp;h=2<");
  });
});

describe("a post's canonical override", () => {
  it("passes only an absolute https URL with no credentials", () => {
    expect(safeCanonicalUrl("https://example.com/middlemarch")).toBe(
      "https://example.com/middlemarch",
    );
    for (const bad of [
      "http://example.com/a",
      "javascript:alert(1)",
      "//example.com/a",
      "/relative",
      "https://user:pw@example.com/a",
      "https://user@example.com/a",
      "not a url",
      "",
      null,
    ])
      expect(safeCanonicalUrl(bad)).toBeUndefined();
  });

  it("is dropped from the head when unsafe, so the page names its own address", () => {
    const link = (canonical: string) =>
      buildMeta({ title: "T", pathname: "/journal/a", canonical }).find(
        (m) => "tagName" in m && m.rel === "canonical",
      );
    expect(link("https://example.com/a")).toMatchObject({ href: "https://example.com/a" });
    expect(link("javascript:alert(1)")).toMatchObject({ href: "https://foxing.app/journal/a" });
  });
});

describe("a book's structured data", () => {
  const book = {
    slug: "republic",
    title: "The Republic",
    author: "Plato",
    authorSlug: null,
    description: null,
    coverUrl: null,
    publicationYear: 1813,
    yearLabel: null,
    isbn13: null,
    language: "en",
    publisher: null,
  };

  it("claims no publication date for a labeled book", () => {
    expect(bookLd(book).datePublished).toBe("1813");
    expect(bookLd({ ...book, yearLabel: "c. 380 BC" }).datePublished).toBeUndefined();
  });
});

describe("what a search result shows", () => {
  const head = (input: Parameters<typeof buildMeta>[0]) => buildMeta(input);
  const title = (meta: ReturnType<typeof buildMeta>) =>
    meta.flatMap((m) => ("title" in m ? [m.title] : []))[0];
  const content = (meta: ReturnType<typeof buildMeta>, key: string) =>
    meta.flatMap((m) =>
      "content" in m && (("name" in m && m.name === key) || ("property" in m && m.property === key))
        ? [m.content]
        : [],
    )[0];

  it("names the site once when a stored search title already ends in it", () => {
    const meta = head({ title: "How to read War and Peace | Foxing", pathname: "/journal/a" });
    expect(title(meta)).toBe("How to read War and Peace | Foxing");
    expect(content(meta, "og:title")).toBe("How to read War and Peace");
    expect(content(meta, "twitter:title")).toBe("How to read War and Peace");
  });

  it("ends a long description on a whole sentence", () => {
    const first = "Dr. Nikola meets P. G. Wodehouse in London.";
    const long = `${first} ${"Then a great many other things happen to them both ".repeat(4)}.`;
    expect(searchDescription(long)).toBe(first);
  });

  it("takes the next text when not even the first sentence fits", () => {
    const long = `${"A very long opening sentence that never seems to stop ".repeat(4)}.`;
    expect(searchDescription(long, "T by A.")).toBe("T by A.");
  });

  it("keeps the whole text for a share card", () => {
    const meta = head({
      title: "T",
      pathname: "/a",
      description: "S.",
      socialDescription: "S. T.",
    });
    expect(content(meta, "description")).toBe("S.");
    expect(content(meta, "og:description")).toBe("S. T.");
  });
});
