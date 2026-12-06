import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { describe, expect, it } from "vitest";
import {
  absoluteUrl,
  articleLd,
  buildMeta,
  journalTagPath,
  safeCanonicalUrl,
} from "../app/lib/seo";

// Journal tags are free text from posts. One tag with "&" made the whole sitemap invalid XML,
// and a space made a broken link.
describe("addresses in the sitemap and the head", () => {
  it("encode the tag as one path segment", () => {
    expect(journalTagPath("sci-fi")).toBe("/journal/tag/sci-fi");
    expect(journalTagPath("war & peace")).toBe("/journal/tag/war%20%26%20peace");
    expect(journalTagPath("a/b")).toBe("/journal/tag/a%2Fb");
    const canonical = (pathname: string) =>
      buildMeta({ title: "T", pathname }).find((m) => "tagName" in m && m.rel === "canonical");
    expect(canonical("/About")).toMatchObject({ href: "https://foxing.app/about" });
    expect(canonical("/Journal/Archive")).toMatchObject({
      href: "https://foxing.app/journal/archive",
    });
    expect(canonical("/Journal/tag/Gothic")).toMatchObject({
      href: "https://foxing.app/journal/tag/Gothic",
    });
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

  it("a <loc> is valid XML whatever the tag", () => {
    const loc = escapeHtml(absoluteUrl(journalTagPath("<b>&")));
    expect(loc).toBe("https://foxing.app/journal/tag/%3Cb%3E%26");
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
