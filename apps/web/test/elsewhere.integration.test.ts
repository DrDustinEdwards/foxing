import { env } from "cloudflare:test";
import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BLOCKED } from "../../../packages/core/src/config/word-filter";
import { type Doc, openLibrary, tomLake } from "./open-library";
import { callApi, db, json, seedBook, seedUser, testApi, wipe } from "./test-api";

/** Where a search's answer is kept: the zone cache, under the search's own words. */
const edge = () => (caches as unknown as { default: Cache }).default;
const kept = (q: string) => `https://foxing.app/kept/elsewhere?q=${encodeURIComponent(q)}`;

const find = (q: string, user?: string) =>
  callApi(testApi(), `/search/elsewhere?q=${encodeURIComponent(q)}`, { user });
const add = (user: string, body: unknown) =>
  callApi(testApi(), "/library/elsewhere", { method: "POST", user, body });
const dune: Doc = {
  key: "/works/OL893414W",
  title: "Dune",
  author_name: ["Frank Herbert"],
  number_of_pages_median: 604,
  isbn: ["9780441172719"],
};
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
        // "Two Hands" has neither word of the search, and a book with both was found, so it is not listed.
      ],
    });
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toContain("q=tom%20lake&fields=key,title,author_name");
    // Open Library asks an app to name itself and a contact.
    expect(asked[0].agent).toMatch(/^Foxing\/.*hello@foxing\.app/);

    // The same search again is answered from what was kept.
    expect((await json<{ books: unknown[] }>(find("tom lake"))).books).toHaveLength(1);
    expect(asked).toHaveLength(1);
  });

  it("lists Open Library's loose matches only when no book has every word of the search", async () => {
    const loose: Doc = { key: "/works/OL6W", title: "Two Hands", author_name: ["A One", "B Two"] };
    openLibrary([loose, { key: "/works/OL7W", title: "The Lake", author_name: ["Tom Stone"] }]);
    // Words in the title and the author together count, and the loose match is dropped.
    expect((await json<{ books: { key: string }[] }>(find("tom lake"))).books).toEqual([
      expect.objectContaining({ key: "OL7W" }),
    ]);

    openLibrary([loose]);
    expect((await json<{ books: { key: string }[] }>(find("anything"))).books).toEqual([
      expect.objectContaining({ key: "OL6W", author: "A One, B Two", coverId: null }),
    ]);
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

  it("keeps two works with one title apart when their authors only share a last name", async () => {
    await seedUser("el_a");
    const poems = { title: "Collected Poems", number_of_pages_median: 240 };
    openLibrary([
      { ...poems, key: "/works/OL9W", author_name: ["R. S. Thomas"] },
      { ...poems, key: "/works/OL8W", author_name: ["Dylan Thomas"] },
    ]);
    await seedBook("dylan", {
      title: "Collected Poems",
      author: "Dylan Thomas",
      slug: "collected-poems-thomas",
      source: "community",
      sourceType: "community",
      openLibraryKey: "OL1W",
    });
    const listed = await json<{ books: { key: string }[] }>(find("anything"));
    expect(listed.books.map((b) => b.key)).toEqual(["OL9W"]);

    const other = await json<{ slug: string }>(add("el_a", { key: "OL9W", status: "want" }));
    expect(other.slug).not.toBe("collected-poems-thomas");
    const dylan = () => db().select().from(schema.books).where(eq(schema.books.id, "dylan"));
    expect((await dylan())[0].pageCount).toBeNull();
    // Open Library files one work twice under one author: that is still the same book.
    expect(await json(add("el_a", { key: "OL8W", status: "want" }))).toEqual({
      slug: "collected-poems-thomas",
    });
    expect((await dylan())[0].pageCount).toBe(240);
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

  const search = (q: string) =>
    json<{ books: { slug: string }[] }>(
      callApi(testApi(), `/search?q=${encodeURIComponent(q)}`),
    ).then((r) => r.books.map((b) => b.slug));

  it("finds the book Foxing holds by its ISBN, in either length and however it is spaced", async () => {
    await seedBook("pp", {
      title: "Pride and Prejudice",
      author: "Jane Austen",
      isbn13: "9780141439518",
    });
    await seedBook("old", { title: "An Old Book", isbn: "0306406152" });
    await seedBook("mine", {
      title: "Only Mine",
      slug: "i_abc",
      source: "import",
      sourceType: "community",
      isbn13: "9780441172719",
    });
    const asked = openLibrary([]);

    for (const q of ["9780141439518", "978-0-14-143951-8", " 0 14 143951 3 "])
      expect(await search(q), q).toEqual(["book-pp"]);
    for (const q of ["0-306-40615-2", "9780306406157"])
      expect(await search(q), q).toEqual(["book-old"]);
    // One reader's own book is not found by its ISBN either, and an ISBN is never matched loosely.
    expect(await search("9780441172719")).toEqual([]);
    expect(await search("9780063327528")).toEqual([]);
    expect(asked).toHaveLength(0);
  });

  it("lists the work Open Library files an ISBN under, and shelves it as one shared book that keeps the ISBN", async () => {
    await seedUser("el_a");
    await seedUser("el_b");
    await edge().delete(kept("isbn:9780063327528"));
    const asked = openLibrary([tomLake, dune]);

    // Each spelling of the ISBN is one search at Open Library, and the list says which ISBN found the book.
    for (const q of ["978-0-06-332752-8", "006332752X", "0-06-332752-x"])
      expect(await json(find(q)), q).toEqual({
        books: [
          {
            key: "OL31098954W",
            title: "Tom Lake",
            author: "Ann Patchett",
            year: 2023,
            coverId: 13454692,
            pageCount: 309,
            isbn13: "9780063327528",
          },
        ],
      });
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toContain("q=isbn%3A9780063327528&");

    const added = await add("el_a", {
      key: "OL31098954W",
      status: "want",
      isbn13: "9780063327528",
    });
    expect(await json(added)).toEqual({ slug: "tom-lake-patchett" });
    await add("el_b", { key: "OL31098954W", status: "reading", isbn13: "9780063327528" });
    const books = await tomLakes();
    expect(books).toHaveLength(1);
    expect(books[0]).toMatchObject({
      isbn13: "9780063327528",
      isbn: "006332752X",
      pageCount: 309,
      coverUrl: "https://covers.foxing.app/tom-lake-patchett.png",
      source: "community",
    });
    expect(await shelved()).toHaveLength(2);
    // From then on Foxing's own search has it, and "More books" does not.
    expect(await search("0-06-332752-X")).toEqual(["tom-lake-patchett"]);
    await edge().delete(kept("isbn:9780063327528"));
    expect(await json(find("9780063327528"))).toEqual({ books: [] });

    // Another edition's ISBN is not on Foxing's book, so its own search finds nothing: the list leads to the book Foxing has.
    openLibrary([{ ...tomLake, isbn: ["9780063327528", "9780141439518"] }, dune]);
    await edge().delete(kept("isbn:9780141439518"));
    expect(await search("9780141439518")).toEqual([]);
    expect((await json<{ books: unknown[] }>(find("9780141439518"))).books).toEqual([
      expect.objectContaining({ key: "OL31098954W", slug: "tom-lake-patchett" }),
    ]);
    // A search by its words still leaves it out: Foxing's own results show it.
    await edge().delete(kept("tom lake"));
    expect(await json(find("tom lake"))).toEqual({ books: [] });

    // An ISBN is kept only with the work Open Library files it under, and a book keeps the first it was given.
    const wrong = { key: "OL893414W", status: "want", isbn13: "9780063327528" };
    expect((await add("el_a", wrong)).status).toBe(404);
    await add("el_a", { key: "OL31098954W", status: "want", isbn13: "9780441172719" });
    expect((await add("el_a", { ...wrong, isbn13: "9780441172719" })).status).toBe(201);
    expect((await tomLakes())[0].isbn13).toBe("9780063327528");
    // A number that is no ISBN is not looked up: the work is, by its key.
    expect((await add("el_a", { ...wrong, isbn13: "9780063327529" })).status).toBe(201);
    expect((await add("el_a", { ...wrong, isbn13: "0441172717" })).status).toBe(422);
  });

  it("reads a number with a wrong check digit as plain words, and lists nothing for an ISBN Open Library does not know", async () => {
    await seedUser("el_a");
    await seedBook("pp", { title: "Pride and Prejudice", isbn13: "9780141439518" });
    await Promise.all(["9780141439519", "isbn:9780765326355"].map((q) => edge().delete(kept(q))));
    const asked = openLibrary([tomLake]);

    expect(await search("9780141439519")).toEqual([]);
    expect((await json<{ books: unknown[] }>(find("978-0141439519"))).books).toHaveLength(1);
    expect(asked[0].url).toContain("q=978-0141439519&");

    expect(await json(find("9780765326355"))).toEqual({ books: [] });
    expect(asked[1].url).toContain("q=isbn%3A9780765326355&");
    const unknown = { key: "OL31098954W", status: "want", isbn13: "9780765326355" };
    expect((await add("el_a", unknown)).status).toBe(404);
    expect(await db().select().from(schema.books)).toHaveLength(1);
  });

  it("gives a shared book its series from Wikidata, and none when Wikidata has none or is down", async () => {
    await seedUser("el_a");
    const body = { key: "OL893414W", status: "want" };
    const series = async () => {
      const [book] = await db().select().from(schema.books).where(eq(schema.books.title, "Dune"));
      return { name: book.seriesName, order: book.seriesOrder };
    };

    // Wikidata failing does not fail the add: the book is made with no series.
    let asked = openLibrary([dune], "down");
    expect((await add("el_a", body)).status).toBe(201);
    expect(await series()).toEqual({ name: null, order: null });
    const wikidata = asked.filter((a) => a.url.startsWith("https://query.wikidata.org/sparql?"));
    expect(wikidata).toHaveLength(1);
    // The book is asked for by its Open Library key, by an app that says who it is.
    expect(decodeURIComponent(wikidata[0].url)).toContain('wdt:P648 "OL893414W"; p:P179');
    expect(wikidata[0].agent).toMatch(/^Foxing\/.*hello@foxing\.app/);

    // A book with no series yet is asked about again when the next reader adds it.
    openLibrary([dune]);
    await add("el_a", body);
    expect(await series()).toEqual({ name: null, order: null });
    asked = openLibrary([dune], { name: " Dune ", n: "1" });
    await add("el_a", body);
    expect(await series()).toEqual({ name: "Dune", order: 1 });
    // Its page says so, and a book with its series is not asked about again.
    const page = await json<{ book: { seriesName: string; seriesOrder: number } }>(
      callApi(testApi(), "/books/dune-herbert"),
    );
    expect(page.book).toMatchObject({ seriesName: "Dune", seriesOrder: 1 });
    asked = openLibrary([dune], { name: "Another" });
    await add("el_a", body);
    expect(await series()).toEqual({ name: "Dune", order: 1 });
    expect(asked.filter((a) => a.url.includes("wikidata"))).toHaveLength(0);
  });

  it("keeps a series with no place in it, and not one whose name is not allowed", async () => {
    await seedUser("el_a");
    const named = async (name: string, doc: Doc) => {
      openLibrary([doc], { name, n: "first" });
      await add("el_a", { key: doc.key.slice(7), status: "want" });
      const [book] = await db()
        .select()
        .from(schema.books)
        .where(eq(schema.books.title, doc.title));
      return { name: book.seriesName, order: book.seriesOrder };
    };
    expect(await named("Dune Chronicles", dune)).toEqual({ name: "Dune Chronicles", order: null });
    expect(await named(`The ${BLOCKED[0]} Cycle`, tomLake)).toEqual({ name: null, order: null });
  });
});
