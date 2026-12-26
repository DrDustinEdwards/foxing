import { env } from "cloudflare:test";
import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BLOCKED } from "../../../packages/core/src/config/word-filter";
import { callApi, db, json, seedBook, seedUser, testApi, wipe } from "./test-api";

type Doc = {
  key: string;
  title: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
  number_of_pages_median?: number;
};
const tomLake: Doc = {
  key: "/works/OL31098954W",
  title: "Tom Lake",
  author_name: ["Ann Patchett"],
  first_publish_year: 2023,
  cover_i: 13454692,
  number_of_pages_median: 309,
};

const png = new Uint8Array(2048);
png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Open Library as the suite knows it: a search answers `docs`, a work's own key answers that work, and a cover is a picture. */
function openLibrary(docs: Doc[]) {
  const asked: { url: string; agent: string | null }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (address: string, init?: RequestInit) => {
      const url = new URL(address);
      asked.push({ url: address, agent: new Headers(init?.headers).get("User-Agent") });
      if (url.host === "covers.openlibrary.org") return new Response(png);
      if (url.host !== "openlibrary.org") return Response.json({});
      if (url.pathname.startsWith("/works/"))
        return Response.json({ description: { value: " A summer in a cherry orchard. " } });
      const q = url.searchParams.get("q") ?? "";
      return Response.json({
        docs: q.startsWith("key:") ? docs.filter((d) => `key:${d.key}` === q) : docs,
      });
    }),
  );
  return asked;
}

/** Where a search's answer is kept: the zone cache, under the search's own words. */
const edge = () => (caches as unknown as { default: Cache }).default;
const kept = (q: string) => `https://foxing.app/kept/elsewhere?q=${encodeURIComponent(q)}`;

const find = (q: string, user?: string) =>
  callApi(testApi(), `/search/elsewhere?q=${encodeURIComponent(q)}`, { user });
const add = (user: string, body: unknown) =>
  callApi(testApi(), "/library/elsewhere", { method: "POST", user, body });
const tomLakes = () => db().select().from(schema.books).where(eq(schema.books.title, "Tom Lake"));
const shelved = () =>
  db()
    .select({
      userId: schema.userBooks.userId,
      bookId: schema.userBooks.bookId,
      status: schema.userBooks.status,
    })
    .from(schema.userBooks);

beforeEach(async () => {
  await wipe();
  await Promise.all(["tom lake", "anything", "lake and pride"].map((q) => edge().delete(kept(q))));
});
afterEach(() => vi.unstubAllGlobals());

describe("books Foxing does not carry, from Open Library", () => {
  it("lists each book once, without the classics Foxing has, and asks Open Library once", async () => {
    await seedBook("pp", { title: "Pride and Prejudice", author: "Jane Austen" });
    const asked = openLibrary([
      { ...tomLake, key: "/works/OL1W", cover_i: undefined },
      tomLake,
      { key: "/works/OL2W", title: "pride and prejudice", author_name: ["Jane Austen"] },
      { key: "/works/OL3W", title: "Tom Lake by Ann Patchett" },
      { key: "/books/OL4M", title: "An Edition", author_name: ["Someone"] },
      { key: "/works/OL5W", title: `A ${BLOCKED[0]} Story`, author_name: ["Someone"] },
      { key: "/works/OL6W", title: "Two Hands", author_name: ["A One", "B Two"], cover_i: -1 },
    ]);

    // Signed out: anyone may search.
    const res = await find("  Tom   LAKE ");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(await json(res)).toEqual({
      books: [
        // Of the two works for one book, the one with a cover.
        {
          key: "OL31098954W",
          title: "Tom Lake",
          author: "Ann Patchett",
          year: 2023,
          coverId: 13454692,
          pageCount: 309,
        },
        {
          key: "OL6W",
          title: "Two Hands",
          author: "A One, B Two",
          year: null,
          coverId: null,
          pageCount: null,
        },
      ],
    });
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toContain("q=tom%20lake&fields=key,title,author_name");
    // Open Library asks an app to name itself and a contact.
    expect(asked[0].agent).toMatch(/^Foxing\/.*hello@foxing\.app/);

    // The same search again is answered from what was kept.
    expect((await json<{ books: unknown[] }>(find("tom lake"))).books).toHaveLength(2);
    expect(asked).toHaveLength(1);
  });

  it("passes a listed book's cover on from Open Library, and nothing that is not a picture", async () => {
    const asked = openLibrary([]);
    const cover = await callApi(testApi(), "/search/elsewhere/cover/13454692");
    expect(cover.status).toBe(200);
    expect(cover.headers.get("Content-Type")).toBe("image/png");
    expect(cover.headers.get("Cache-Control")).toBe("public, max-age=2592000, immutable");
    expect((await cover.arrayBuffer()).byteLength).toBe(2048);
    expect(asked.map((a) => a.url)).toEqual(["https://covers.openlibrary.org/b/id/13454692-M.jpg"]);

    // Only a cover's number is an address here.
    for (const id of ["0", "-1", "1.5", "abc", "1%2F..%2F2"])
      expect((await callApi(testApi(), `/search/elsewhere/cover/${id}`)).status).toBe(404);
    expect(asked).toHaveLength(1);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>no cover</html>")),
    );
    expect((await callApi(testApi(), "/search/elsewhere/cover/7")).status).toBe(404);
  });

  it("answers an empty list, which nothing keeps, when Open Library fails or is not asked", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 503 })),
    );
    const failed = await find("anything");
    expect(failed.status).toBe(200);
    expect(failed.headers.get("Cache-Control")).toBe("no-store");
    expect(await json(failed)).toEqual({ books: [] });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connection reset");
      }),
    );
    expect(await json(find("anything"))).toEqual({ books: [] });
    expect(await edge().match(kept("anything"))).toBeUndefined();
    // A dropped connection is tried once more, and no further.
    expect(fetch).toHaveBeenCalledTimes(2);

    // One letter is no search.
    expect(await json(find("a"))).toEqual({ books: [] });
    expect(fetch).toHaveBeenCalledTimes(2);

    // A search whose first ask drops is answered by the second.
    const asked = openLibrary([tomLake]);
    const answers = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementationOnce(async (...args) => {
      await answers(...args);
      throw new Error("connection reset");
    });
    expect((await json<{ books: unknown[] }>(find("tom lake"))).books).toHaveLength(1);
    expect(asked).toHaveLength(2);
  });

  it("makes one community book with its cover, shelves it, and a second reader shares it", async () => {
    await seedUser("el_a");
    await seedUser("el_b");
    const asked = openLibrary([tomLake]);

    // What a browser says about the book is not kept: Open Library's own title, author, and cover are.
    const first = await add("el_a", {
      key: "OL31098954W",
      status: "reading",
      title: "Another Title",
      author: "Nobody",
      coverId: 1,
    });
    expect(first.status).toBe(201);
    expect(await json(first)).toEqual({ slug: "tom-lake-patchett" });

    const [book] = await db().select().from(schema.books);
    expect(book).toMatchObject({
      title: "Tom Lake",
      author: "Ann Patchett",
      authorSlug: "ann-patchett",
      slug: "tom-lake-patchett",
      source: "community",
      sourceType: "community",
      openLibraryKey: "OL31098954W",
      publicationYear: 2023,
      pageCount: 309,
      addedBy: null,
      coverUrl: "https://covers.foxing.app/tom-lake-patchett.png",
      description: "A summer in a cherry orchard.",
    });
    expect((await env.COVERS.head("tom-lake-patchett.png"))?.httpMetadata?.contentType).toBe(
      "image/png",
    );
    expect(asked.map((a) => a.url)).toContain("https://covers.openlibrary.org/b/id/13454692-L.jpg");
    // Its page is public, as a book Foxing holds no text for.
    const page = await json<{ book: { title: string; community: boolean; readable: boolean } }>(
      callApi(testApi(), "/books/tom-lake-patchett"),
    );
    expect(page.book).toMatchObject({ title: "Tom Lake", community: true, readable: false });

    const covers = asked.filter((a) => a.url.includes("covers.openlibrary.org")).length;
    expect(await json(add("el_b", { key: "OL31098954W", status: "want" }))).toEqual({
      slug: "tom-lake-patchett",
    });
    expect(await tomLakes()).toHaveLength(1);
    expect((await shelved()).sort((a, b) => a.userId.localeCompare(b.userId))).toEqual([
      { userId: "el_a", bookId: book.id, status: "reading" },
      { userId: "el_b", bookId: book.id, status: "want" },
    ]);
    // A book already on the shelf keeps its status: the button sends "want" for every book.
    for (const status of ["reading", "finished"] as const) {
      await db()
        .update(schema.userBooks)
        .set({ status })
        .where(eq(schema.userBooks.userId, "el_a"));
      expect(await json(add("el_a", { key: "OL31098954W", status: "want" }))).toEqual({
        slug: "tom-lake-patchett",
      });
      expect((await shelved()).find((s) => s.userId === "el_a")?.status).toBe(status);
    }
    // The cover is fetched once.
    expect(asked.filter((a) => a.url.includes("covers.openlibrary.org"))).toHaveLength(covers);
  });

  it("keeps one book when two readers add the same work at once", async () => {
    await seedUser("el_a");
    await seedUser("el_b");
    openLibrary([tomLake]);
    const body = { key: "OL31098954W", status: "want" };
    const both = await Promise.all([add("el_a", body), add("el_b", body)]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    expect(await tomLakes()).toHaveLength(1);
    expect(await shelved()).toHaveLength(2);
  });

  it("joins the book a club pick or the catalog already made, and never one reader's own", async () => {
    await seedUser("el_a");
    openLibrary([
      tomLake,
      { key: "/works/OL2W", title: "Pride and Prejudice", author_name: ["Jane Austen"] },
      { key: "/works/OL7W", title: "Only Mine", author_name: ["A Writer"] },
    ]);
    // As the club picks job makes one (adminRepo.addFoundPick).
    await seedBook("pick", {
      title: "Tom Lake",
      author: "Ann Patchett",
      slug: "tom-lake-patchett",
      source: "community",
      sourceType: "community",
      coverUrl: "https://covers.foxing.app/tom-lake-patchett.jpg",
    });
    await seedBook("pp", { title: "Pride and Prejudice", author: "Jane Austen" });
    await seedBook("mine", {
      title: "Only Mine",
      author: "A Writer",
      slug: "i_abc",
      source: "import",
      sourceType: "community",
      addedBy: "el_a",
    });

    // A community book and a classic are in Foxing's own search, so neither is listed; one reader's own book is in neither.
    const listed = await json<{ books: { key: string }[] }>(find("lake and pride"));
    expect(listed.books.map((b) => b.key)).toEqual(["OL7W"]);
    const own_ = (q: string) =>
      json<{ books: { slug: string }[] }>(callApi(testApi(), `/search?q=${q}`)).then((r) =>
        r.books.map((b) => b.slug),
      );
    expect(await own_("tom+lake")).toEqual(["tom-lake-patchett"]);
    expect(await own_("only+mine")).toEqual([]);

    expect(await json(add("el_a", { key: "OL31098954W", status: "want" }))).toEqual({
      slug: "tom-lake-patchett",
    });
    expect(await json(add("el_a", { key: "OL2W", status: "finished" }))).toEqual({
      slug: "book-pp",
    });
    const own = await json<{ slug: string }>(add("el_a", { key: "OL7W", status: "want" }));
    expect(own.slug).toBe("only-mine-writer");

    expect(await db().select().from(schema.books)).toHaveLength(4);
    expect((await shelved()).map((s) => s.bookId).sort()).toEqual(
      [
        "pick",
        "pp",
        (await db().select().from(schema.books)).find((b) => b.slug === own.slug)!.id,
      ].sort(),
    );
    // The pick's own cover is left as it was, and the page count it lacked is Open Library's.
    expect((await tomLakes())[0]).toMatchObject({
      coverUrl: "https://covers.foxing.app/tom-lake-patchett.jpg",
      pageCount: 309,
    });
  });

  it("gives a book in another alphabet, or with a taken address, an address of its own", async () => {
    await seedUser("el_a");
    openLibrary([
      { key: "/works/OL8W", title: "Война и мир", author_name: ["Лев Толстой"] },
      { key: "/works/OL9W", title: "Tom Lake!", author_name: ["Sam Patchett"] },
      tomLake,
    ]);
    const war = await json<{ slug: string }>(add("el_a", { key: "OL8W", status: "want" }));
    expect(war.slug).toMatch(/^l_[a-z0-9]{14}$/);
    await add("el_a", { key: "OL31098954W", status: "want" });
    const other = await json<{ slug: string }>(add("el_a", { key: "OL9W", status: "want" }));
    expect(other.slug).toMatch(/^tom-lake-patchett-[a-z0-9_-]{8}$/);
    expect(await db().select().from(schema.books)).toHaveLength(3);
  });

  it("refuses a work Open Library does not know, a title that is not allowed, and a reader who is signed out", async () => {
    await seedUser("el_a");
    openLibrary([{ key: "/works/OL5W", title: `A ${BLOCKED[0]} Story`, author_name: ["Someone"] }]);

    expect((await add("", { key: "OL31098954W", status: "want" })).status).toBe(401);
    expect((await add("el_a", { key: "OL404W", status: "want" })).status).toBe(404);
    expect((await add("el_a", { key: "OL5W", status: "want" })).status).toBe(422);
    for (const key of ["/works/OL5W", "OL5M", "OL5W&q=x", ""])
      expect((await add("el_a", { key, status: "want" })).status).toBe(422);
    expect((await add("el_a", { key: "OL5W", status: "owned" })).status).toBe(422);

    // Open Library not answering is said, and nothing is made.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 500 })),
    );
    expect((await add("el_a", { key: "OL31098954W", status: "want" })).status).toBe(503);
    expect(await db().select().from(schema.books)).toHaveLength(0);
    expect(await shelved()).toHaveLength(0);
  });
});
