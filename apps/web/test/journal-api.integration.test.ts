// What the phone reads of the Journal: one live post, with the body the website draws.
import { schema } from "@foxing/core";
import type { JournalPost } from "@foxing/types";
import { beforeEach, expect, it } from "vitest";
import { callApi, db, json, testApi, wipe } from "./test-api";

const api = testApi();
const post = (slug: string, more: Partial<typeof schema.journalPosts.$inferInsert> = {}) => ({
  slug,
  title: `Post ${slug}`,
  content: "On *Emma*, at [her page](/book/emma-austen).",
  isPublished: true,
  publishedAt: new Date(1_779_000_000_000),
  ...more,
});

beforeEach(wipe);

it("answers a live post as the website draws it, with its series", async () => {
  await db()
    .insert(schema.journalPosts)
    .values([
      post("two", {
        series: "Austen",
        seriesPart: 2,
        coverImageUrl: "/media/journal/emma.jpg",
        coverImageAlt: "Emma",
      }),
      post("one", { series: "Austen", seriesPart: 1, showPublishedAt: false }),
    ]);
  const res = await callApi(api, "/journal/two");
  expect(res.headers.get("cache-control")).toContain("public");
  expect(await json<JournalPost>(res)).toEqual({
    slug: "two",
    title: "Post two",
    author: null,
    publishedAt: 1_779_000_000_000,
    readingTimeMinutes: null,
    cover: { src: "/media/journal/emma.jpg", alt: "Emma", width: null, height: null },
    series: {
      name: "Austen",
      parts: [
        { slug: "one", title: "Post one" },
        { slug: "two", title: "Post two" },
      ],
    },
    html: '<p>On <em>Emma</em>, at <a href="/books/emma-austen">her page</a>.</p>',
  });
  expect((await json<JournalPost>(callApi(api, "/journal/one"))).publishedAt).toBeNull();
});

it("answers a renamed post at its old address, and no draft", async () => {
  await db()
    .insert(schema.journalPosts)
    .values([post("new"), post("draft", { isPublished: false })]);
  await db().insert(schema.journalSlugRedirects).values({ fromSlug: "old", toSlug: "new" });
  expect((await json<JournalPost>(callApi(api, "/journal/old"))).slug).toBe("new");
  expect((await callApi(api, "/journal/draft")).status).toBe(404);
});
