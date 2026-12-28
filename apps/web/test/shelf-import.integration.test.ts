import { env } from "cloudflare:test";
import { readShelfFile, sendShelf, shelfImportWords } from "@foxing/client/shelf-file";
import { eraseAccountData, importShelf, schema } from "@foxing/core";
import type { ImportShelfRow } from "@foxing/types";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BLOCKED } from "../../../packages/core/src/config/word-filter";
import { type Doc, openLibrary, tomLake } from "./open-library";
import { callApi, noMoney, seedBook, seedUser, testApi, db, wipe } from "./test-api";

const GOODREADS = `Book Id,Title,Author,Author l-f,ISBN,ISBN13,My Rating,Date Read,Exclusive Shelf,My Review
1,"Pride and Prejudice","Jane Austen","Austen, Jane","=""0141439513""","=""9780141439518""",5,2024/03/09,read,"Loved it, twice."
2,"Dune (Dune, #1)","Frank Herbert","Herbert, Frank","","=""9780441172719""",0,,currently-reading,
3,"A Book Nobody Carries","Some Writer","Writer, Some","","",3,2023/01/02,read,
4,"On My List","Another Writer","Writer, Another","","",0,,to-read,
`;

const STORYGRAPH = `Title,Authors,ISBN/UID,Format,Read Status,Last Date Read,Star Rating,Review
Middlemarch,"George Eliot, Someone Else",9780141439549,paperback,did-not-finish,,3.75,
`;

const NONE = { done: 0, matched: 0, found: 0, kept: 0, already: 0, skipped: 0, full: 0, club: 0 };

/** A book with this is one Foxing has the text of. */
const TEXT = "books/a/manifest.json";

const send = (user: string, rows: unknown) =>
  callApi(testApi(), "/library/import", { method: "POST", user, body: { rows } });

/** The app's own client, as far as the import uses it. */
const apiAs = (user: string) => ({
  post: async <T>(path: string, body: unknown = {}) => {
    const res = await callApi(testApi(), path, { method: "POST", user, body });
    if (!res.ok) throw new Error(`status ${res.status}`);
    return (await res.json()) as T;
  },
});

const shelf = (userId: string) =>
  db()
    .select({
      title: schema.books.title,
      source: schema.books.source,
      slug: schema.books.slug,
      seriesName: schema.books.seriesName,
      seriesOrder: schema.books.seriesOrder,
      status: schema.userBooks.status,
      finishedAt: schema.userBooks.finishedAt,
    })
    .from(schema.userBooks)
    .innerJoin(schema.books, eq(schema.userBooks.bookId, schema.books.id))
    .where(eq(schema.userBooks.userId, userId));

/** The reader's own row for each book, with the book as Foxing holds it. */
const copies = (userId: string) =>
  db()
    .select({ book: schema.books, mine: schema.userBooks })
    .from(schema.userBooks)
    .innerJoin(schema.books, eq(schema.userBooks.bookId, schema.books.id))
    .where(eq(schema.userBooks.userId, userId));

/** An import with no wait between lookups, as one request makes it. */
const bring = (userId: string, rows: ImportShelfRow[]) =>
  importShelf(db(), env, userId, rows, undefined, undefined, 0);

/** Open Library knows no book unless a test says so. */
let asked: ReturnType<typeof openLibrary>;
beforeEach(async () => {
  await wipe();
  asked = openLibrary([]);
});
afterEach(() => vi.unstubAllGlobals());

describe("importing shelves from Goodreads and StoryGraph", () => {
  it("reads both files, and nothing from a file that is neither", () => {
    const rows = readShelfFile(GOODREADS);
    expect(rows).toHaveLength(4);
    expect(rows?.[0]).toEqual({
      title: "Pride and Prejudice",
      author: "Jane Austen",
      isbn: "9780141439518",
      status: "finished",
      finishedAt: new Date(2024, 2, 9, 12).getTime(),
      ratingHalf: 10,
      review: "Loved it, twice.",
    });
    expect(rows?.[1]).toMatchObject({ status: "reading", isbn: "9780441172719" });
    expect(rows?.[1]).not.toHaveProperty("ratingHalf");
    expect(rows?.[3].status).toBe("want");

    const [other] = readShelfFile(STORYGRAPH) ?? [];
    expect(other).toMatchObject({
      title: "Middlemarch",
      author: "George Eliot",
      status: "abandoned",
      ratingHalf: 8,
    });
    expect(readShelfFile("name,email\nA,b@example.com\n")).toBeNull();
  });

  it("shelves Foxing's own book where it has one, keeps the rest, and a second run changes nothing", async () => {
    await seedUser("imp_a");
    await seedBook("imp_pp", {
      title: "Pride and Prejudice",
      author: "Jane Austen",
      epubUrl: TEXT,
    });
    const rows = readShelfFile(GOODREADS);

    const seen: number[] = [];
    const first = await sendShelf(apiAs("imp_a"), rows ?? [], (done) => seen.push(done));
    expect(first).toEqual({
      result: { ...NONE, done: 4, matched: 1, kept: 3 },
      error: null,
    });
    expect(seen).toEqual([0, 4]);

    const books = await shelf("imp_a");
    expect(books).toHaveLength(4);
    const pride = books.find((b) => b.title === "Pride and Prejudice");
    expect(pride).toMatchObject({ source: "gutenberg", status: "finished" });
    expect(pride?.finishedAt?.getTime()).toBe(new Date(2024, 2, 9, 12).getTime());
    const kept = books.filter((b) => b.source === "import");
    // Goodreads writes the series after the title: it is kept apart, on the reader's own book.
    expect(kept.map((b) => b.title).sort()).toEqual([
      "A Book Nobody Carries",
      "Dune",
      "On My List",
    ]);
    expect(kept.find((b) => b.title === "Dune")).toMatchObject({
      seriesName: "Dune",
      seriesOrder: 1,
    });
    expect(kept.filter((b) => b.seriesName)).toHaveLength(1);
    // Private until looked at: its address is not one a catalog book can have.
    expect(kept.every((b) => b.slug.startsWith("i_"))).toBe(true);

    // The rating and review arrive as a private diary entry, on the day the book was finished.
    const diary = await db()
      .select()
      .from(schema.diaryEntries)
      .where(eq(schema.diaryEntries.userId, "imp_a"));
    expect(diary).toHaveLength(2);
    expect(diary.every((d) => d.visibility === "private")).toBe(true);
    expect(diary.find((d) => d.review)?.ratingHalf).toBe(10);

    const again = await send("imp_a", rows);
    expect(await again.json()).toEqual({ ...NONE, done: 4, already: 4 });
    expect(await shelf("imp_a")).toHaveLength(4);
    expect(
      await db().select().from(schema.diaryEntries).where(eq(schema.diaryEntries.userId, "imp_a")),
    ).toHaveLength(2);
  });

  const row = { title: "Only Mine", author: "A Writer", status: "want" };
  const made = () =>
    db()
      .select({ addedBy: schema.books.addedBy })
      .from(schema.books)
      .where(and(eq(schema.books.source, "import"), eq(schema.books.title, "Only Mine")));

  it("gives each reader their own kept book, and removes it with the account", async () => {
    await seedUser("imp_b");
    await seedUser("imp_c");
    await send("imp_b", [row]);
    await send("imp_c", [row]);
    expect((await made()).map((b) => b.addedBy).sort()).toEqual(["imp_b", "imp_c"]);

    await eraseAccountData(db(), "imp_b", {}, noMoney(), []);
    expect((await made()).map((b) => b.addedBy)).toEqual(["imp_c"]);
  });

  it("refuses a request that is signed out, too long or of a shelf that is not one", async () => {
    await seedUser("imp_c");
    expect((await send("", [row])).status).toBe(401);
    expect(
      (
        await send(
          "imp_c",
          Array.from({ length: 26 }, () => row),
        )
      ).status,
    ).toBe(422);
    expect((await send("imp_c", [{ ...row, status: "burned" }])).status).toBe(422);
  });

  it("sends the books a reader wants to read on to their club's want list, once, and to no club they are not in", async () => {
    await seedUser("imp_d");
    await seedUser("imp_e");
    const made = await callApi(testApi(), "/clubs", {
      method: "POST",
      user: "imp_d",
      body: { name: "Import club" },
    });
    const clubId = ((await made.json()) as { club: { id: string } }).club.id;
    // One book read and one to read: the import waits a second between the books it looks up.
    const rows = (readShelfFile(GOODREADS) ?? []).slice(-2);
    const sendTo = (user: string) =>
      callApi(testApi(), "/library/import", { method: "POST", user, body: { rows, clubId } });

    expect(await (await sendTo("imp_d")).json()).toMatchObject({ club: 1 });
    const want = async () => {
      const res = await callApi(testApi(), `/clubs/${clubId}/shelf`, { user: "imp_d" });
      return ((await res.json()) as { want: { book: { title: string } }[] }).want;
    };
    expect((await want()).map((w) => w.book.title)).toEqual(["On My List"]);

    // A second run finds the book on the list and on the shelf, and adds neither again.
    expect(await (await sendTo("imp_d")).json()).toMatchObject({ already: 2, club: 0 });
    expect(await want()).toHaveLength(1);

    expect((await sendTo("imp_e")).status).toBe(404);
    expect(await want()).toHaveLength(1);
  });

  it("keeps no more of a reader's own books than the limit, and still shelves what Foxing carries", async () => {
    await seedUser("imp_f");
    await seedBook("imp_mm", { title: "Middlemarch", author: "George Eliot", epubUrl: TEXT });
    const want = (title: string, author = "A Writer") => ({
      title,
      author,
      status: "want" as const,
    });
    const upTo = (limit: number, ...rows: ReturnType<typeof want>[]) =>
      importShelf(db(), env, "imp_f", rows, undefined, limit);
    await upTo(2, want("First"));
    const result = await upTo(
      2,
      want("Second"),
      want("One Too Many"),
      want("First"),
      want("Middlemarch", "George Eliot"),
    );
    expect(result).toEqual({ ...NONE, done: 4, matched: 1, kept: 1, already: 1, full: 1 });
    expect((await shelf("imp_f")).map((b) => b.title).sort()).toEqual([
      "First",
      "Middlemarch",
      "Second",
    ]);
    expect(shelfImportWords(result).at(-1)).toBe(
      "1 book left out: you have imported 10,000 books Foxing does not carry, the most one reader can.",
    );
  });

  it("says what happened in plain words", () => {
    expect(shelfImportWords({ ...NONE, done: 6, matched: 1, found: 3, kept: 2, club: 1 })).toEqual([
      "1 book added that you can read on Foxing.",
      "3 books added with their details, and their covers where Open Library has one.",
      "2 books Foxing could not find, kept on your shelves by title and author.",
      "1 book you want to read sent to your club's want list.",
    ]);
  });

  const TOM_LAKE = { isbn13: "9780063327528", isbn: "006332752X" };
  const read = (title: string, author: string, more: Partial<ImportShelfRow> = {}) => ({
    title,
    author,
    status: "finished" as const,
    ...more,
  });

  it("shelves the shared book with a row's ISBN, or its title, and writes nothing from the file on it", async () => {
    await seedUser("imp_g");
    const held = {
      title: "Tom Lake",
      author: "Ann Patchett",
      slug: "tom-lake-patchett",
      source: "community",
      sourceType: "community",
      isbn13: TOM_LAKE.isbn13,
      pageCount: 309,
    };
    await seedBook("lake", held);
    await seedBook("dune", {
      ...held,
      title: "Dune",
      author: "Frank Herbert",
      slug: "dune",
      isbn13: null,
    });

    const result = await bring("imp_g", [
      // Another edition's title and an initial for a name: the ISBN alone says which book it is.
      read("Tom Lake: A Novel (Reese's Picks, #101)", "A. Patchett", {
        isbn: "006332752X",
        pageCount: 320,
        format: "audiobook",
      }),
      read("Dune (Dune, #1)", "Frank Herbert", { isbn: "9780441172719", pageCount: 604 }),
    ]);
    expect(result).toEqual({ ...NONE, done: 2, found: 2 });
    expect(asked).toHaveLength(0);

    const mine = await copies("imp_g");
    expect(mine.map((c) => c.book.id).sort()).toEqual(["dune", "lake"]);
    // The length and kind of the reader's own copy are on their own row.
    expect(mine.find((c) => c.book.id === "lake")?.mine).toMatchObject({
      pageCountOverride: 320,
      format: "audiobook",
    });
    expect(mine.find((c) => c.book.id === "lake")?.book).toMatchObject({
      ...held,
      seriesName: null,
    });
    expect(mine.find((c) => c.book.id === "dune")?.book).toMatchObject({
      title: "Dune",
      isbn13: null,
      isbn: null,
      pageCount: 309,
      seriesName: null,
    });
    expect(await db().select().from(schema.books)).toHaveLength(2);
  });

  it("brings a book Foxing does not hold in from Open Library by its ISBN, as one shared book with its cover", async () => {
    await seedUser("imp_h");
    await seedUser("imp_i");
    asked = openLibrary([tomLake]);
    const row = read("TOM LAKE (signed copy)", "Patchett, Ann", {
      isbn: "9780063327528",
      pageCount: 400,
    });

    const first = await send("imp_h", [row]);
    expect(await first.json()).toEqual({ ...NONE, done: 1, found: 1 });
    const [mine] = await copies("imp_h");
    // The title, author, length, and description are Open Library's; the file's are not kept on the shared book.
    expect(mine.book).toMatchObject({
      title: "Tom Lake",
      author: "Ann Patchett",
      slug: "tom-lake-patchett",
      source: "community",
      addedBy: null,
      openLibraryKey: "OL31098954W",
      ...TOM_LAKE,
      pageCount: 309,
      coverUrl: "https://covers.foxing.app/tom-lake-patchett.png",
      description: "A summer in a cherry orchard.",
    });
    expect((await env.COVERS.head("tom-lake-patchett.png"))?.size).toBe(2048);
    expect(mine.mine).toMatchObject({ status: "finished", pageCountOverride: 400 });
    expect(asked[0].url).toContain("q=isbn%3A9780063327528&");

    // The next reader with the book finds it here, and Open Library is not asked again.
    const before = asked.length;
    expect(await bring("imp_i", [row])).toEqual({ ...NONE, done: 1, found: 1 });
    expect((await copies("imp_i"))[0].book.id).toBe(mine.book.id);
    expect(asked).toHaveLength(before);
    expect(await db().select().from(schema.books)).toHaveLength(1);
  });

  it("keeps a row as the reader's own, with its length and ISBN, when no shared book can be made for it", async () => {
    await seedUser("imp_j");
    const blocked: Doc = {
      key: "/works/OL5W",
      title: `A ${BLOCKED[0]} Story`,
      author_name: ["Some Writer"],
      isbn: ["9780141439549"],
    };
    asked = openLibrary([{ ...tomLake, isbn: ["9780441172719"] }, blocked]);
    const rows = [
      read("No Number", "A Writer", { pageCount: 222, format: "print" }),
      // Open Library does not know the first, files the second under another book, and names the third in words that are not allowed.
      read("Unknown There", "A Writer", { isbn: "0765326353", pageCount: 333 }),
      read("Dune", "Frank Herbert", { isbn: "9780441172719" }),
      read("A Story", "Some Writer", { isbn: "9780141439549" }),
    ];

    expect(await bring("imp_j", rows)).toEqual({ ...NONE, done: 4, kept: 4 });
    expect(asked).toHaveLength(3);
    const mine = await copies("imp_j");
    expect(mine.every((c) => c.book.source === "import" && c.book.addedBy === "imp_j")).toBe(true);
    expect(mine.every((c) => !c.book.coverUrl && !c.book.pageCount)).toBe(true);
    const of = (title: string) => mine.find((c) => c.book.title === title);
    expect(of("No Number")).toMatchObject({
      book: { isbn13: null, isbn: null },
      mine: { pageCountOverride: 222, format: "print" },
    });
    expect(of("Unknown There")).toMatchObject({
      book: { isbn13: "9780765326355", isbn: "0765326353" },
      mine: { pageCountOverride: 333, format: null },
    });
    expect(of("A Story")?.book.isbn13).toBe("9780141439549");

    // Sent again, each is found as their own book, and Open Library is asked nothing more.
    expect(await bring("imp_j", rows)).toEqual({ ...NONE, done: 4, already: 4 });
    expect(asked).toHaveLength(3);
    expect(await db().select().from(schema.books)).toHaveLength(4);
  });

  it("looks up five books in one request, stops there, and takes the rest in the next", async () => {
    await seedUser("imp_k");
    await seedBook("imp_mm", { title: "Middlemarch", author: "George Eliot", epubUrl: TEXT });
    const isbns = ["9780141439518", "9780441172719", "9780141439549", "9780306406157"];
    const rows = [
      read("Middlemarch", "George Eliot"),
      ...[...isbns, "9780765326355", "9780063327528", "9780804429573"].map((isbn, i) =>
        read(`Book ${i}`, "A Writer", { isbn }),
      ),
      read("Last", "A Writer"),
    ];

    // The app sends from where each answer stopped, so no row is left out.
    const calls: { sent: number; lookups: number }[] = [];
    const seen: number[] = [];
    const sent = await sendShelf(
      {
        post: async <T>(_path: string, body: unknown = {}) => {
          const part = (body as { rows: ImportShelfRow[] }).rows;
          const before = asked.length;
          const answer = await bring("imp_k", part);
          calls.push({ sent: part.length, lookups: asked.length - before });
          return answer as T;
        },
      },
      rows,
      (done) => seen.push(done),
    );
    expect(sent).toEqual({ result: { ...NONE, done: 9, matched: 1, kept: 8 }, error: null });
    expect(calls).toEqual([
      { sent: 9, lookups: 5 },
      { sent: 3, lookups: 2 },
    ]);
    expect(seen).toEqual([0, 6, 9]);
    expect(await copies("imp_k")).toHaveLength(9);
  });

  it("reads a series out of a Goodreads title for the reader's own book, and finds a book kept with it in the title", async () => {
    await seedUser("imp_l");
    await seedBook("old", {
      title: "Words of Radiance (The Stormlight Archive, #2)",
      author: "Brandon Sanderson",
      slug: "i_old",
      source: "import",
      sourceType: "community",
      addedBy: "imp_l",
    });
    asked = openLibrary([], { name: "From Wikidata", n: "9" });
    const result = await bring("imp_l", [
      read("Words of Radiance (The Stormlight Archive, #2)", "Brandon Sanderson"),
      read("Edgedancer (The Stormlight Archive, #2.5)", "Brandon Sanderson"),
      read("Mort (Discworld, #4; Death, #1)", "Terry Pratchett"),
      read("Candide (Penguin Classics)", "Voltaire"),
    ]);
    expect(result).toEqual({ ...NONE, done: 4, kept: 4 });
    const mine = (await copies("imp_l")).map((c) => c.book);
    expect(mine).toHaveLength(4);
    const kept = (title: string) => {
      const book = mine.find((b) => b.title === title);
      return book && { name: book.seriesName, order: book.seriesOrder };
    };
    expect(kept("Edgedancer")).toEqual({ name: "The Stormlight Archive", order: 2.5 });
    expect(kept("Mort")).toEqual({ name: "Discworld", order: 4 });
    expect(kept("Candide (Penguin Classics)")).toEqual({ name: null, order: null });
    // The book kept before is the same book, left as it was.
    expect(mine.find((b) => b.id === "old")?.seriesName).toBeNull();
    expect(asked).toHaveLength(0);
  });
});
