// A book page's rendered texts are kept on the book row: the first render stores them, a later one with the same texts
// reads them without rendering, and a changed text renders again.
import { env } from "cloudflare:test";
import { catalogRepo, createDb, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { renderedTexts } from "../app/lib/book-texts.server";

const db = () => createDb(env.DB);
const stored = async () =>
  (await db().select().from(schema.books).where(eq(schema.books.id, "bt-1")))[0]?.renderedTexts;
const until = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 50 && !(await check()); i++) await new Promise((r) => setTimeout(r, 20));
};

beforeAll(async () => {
  await db().insert(schema.books).values({
    id: "bt-1",
    title: "Sample Book",
    author: "Ada Sample",
    slug: "sample-book-sample",
    source: "gutenberg",
    sourceType: "catalog",
    language: "en",
  });
});

describe("book texts on the book row", () => {
  it("stores the first render, reads it back unchanged, and renders again when a text changes", async () => {
    const texts = ["A *quiet* novel.", null, "Read the first book first.", null];
    const first = await renderedTexts(db(), "bt-1", { renderedTexts: null }, texts);
    expect(first[0]).toContain("<em>quiet</em>");
    expect(first[1]).toBeNull();
    await until(async () => (await stored()) != null);
    const row = await stored();
    expect(row?.html).toEqual(first);

    // The stored copy is returned as it is: a marker in it proves nothing was rendered.
    const marked = { key: row!.key, html: ["<p>stored</p>", null, null, null] };
    expect(await renderedTexts(db(), "bt-1", { renderedTexts: marked }, texts)).toEqual(
      marked.html,
    );

    const changed = ["A loud novel.", null, "Read the first book first.", null];
    const again = await renderedTexts(db(), "bt-1", { renderedTexts: marked }, changed);
    expect(again[0]).toContain("loud");
    await until(async () => (await stored())?.key !== row!.key);
    expect((await stored())?.key).not.toBe(row!.key);
    expect((await catalogRepo.getBookById(db(), "bt-1"))?.renderedTexts?.html[0]).toContain("loud");
  });
});
