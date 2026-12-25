import { readShelfFile, sendShelf, shelfImportWords } from "@foxing/client/shelf-file";
import { eraseAccountData, importShelf, schema } from "@foxing/core";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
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
      status: schema.userBooks.status,
      finishedAt: schema.userBooks.finishedAt,
    })
    .from(schema.userBooks)
    .innerJoin(schema.books, eq(schema.userBooks.bookId, schema.books.id))
    .where(eq(schema.userBooks.userId, userId));

beforeEach(wipe);

describe("importing shelves from Goodreads and StoryGraph", () => {
  it("reads both files, and nothing from a file that is neither", () => {
    const rows = readShelfFile(GOODREADS);
    expect(rows).toHaveLength(4);
    expect(rows?.[0]).toEqual({
      title: "Pride and Prejudice",
      author: "Jane Austen",
      isbn13: "9780141439518",
      status: "finished",
      finishedAt: new Date(2024, 2, 9, 12).getTime(),
      ratingHalf: 10,
      review: "Loved it, twice.",
    });
    expect(rows?.[1]).toMatchObject({ status: "reading", isbn13: "9780441172719" });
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
    await seedBook("imp_pp", { title: "Pride and Prejudice", author: "Jane Austen" });
    const rows = readShelfFile(GOODREADS);

    const seen: number[] = [];
    const first = await sendShelf(apiAs("imp_a"), rows ?? [], (done) => seen.push(done));
    expect(first).toEqual({
      result: { matched: 1, kept: 3, already: 0, skipped: 0, full: 0, club: 0 },
      error: null,
    });
    expect(seen).toEqual([0, 4]);

    const books = await shelf("imp_a");
    expect(books).toHaveLength(4);
    const pride = books.find((b) => b.title === "Pride and Prejudice");
    expect(pride).toMatchObject({ source: "gutenberg", status: "finished" });
    expect(pride?.finishedAt?.getTime()).toBe(new Date(2024, 2, 9, 12).getTime());
    const kept = books.filter((b) => b.source === "import");
    expect(kept.map((b) => b.title).sort()).toEqual([
      "A Book Nobody Carries",
      "Dune (Dune, #1)",
      "On My List",
    ]);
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
    expect(await again.json()).toEqual({
      matched: 0,
      kept: 0,
      already: 4,
      skipped: 0,
      full: 0,
      club: 0,
    });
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
    const rows = readShelfFile(GOODREADS) ?? [];
    const sendTo = (user: string) =>
      callApi(testApi(), "/library/import", { method: "POST", user, body: { rows, clubId } });

    expect(await (await sendTo("imp_d")).json()).toMatchObject({ club: 1 });
    const want = async () => {
      const res = await callApi(testApi(), `/clubs/${clubId}/shelf`, { user: "imp_d" });
      return ((await res.json()) as { want: { book: { title: string } }[] }).want;
    };
    expect((await want()).map((w) => w.book.title)).toEqual(["On My List"]);

    // A second run finds the book on the list and on the shelf, and adds neither again.
    expect(await (await sendTo("imp_d")).json()).toMatchObject({ already: 4, club: 0 });
    expect(await want()).toHaveLength(1);

    expect((await sendTo("imp_e")).status).toBe(404);
    expect(await want()).toHaveLength(1);
  });

  it("keeps no more of a reader's own books than the limit, and still shelves what Foxing carries", async () => {
    await seedUser("imp_f");
    await seedBook("imp_mm", { title: "Middlemarch", author: "George Eliot" });
    const want = (title: string, author = "A Writer") => ({
      title,
      author,
      status: "want" as const,
    });
    const upTo = (limit: number, ...rows: ReturnType<typeof want>[]) =>
      importShelf(db(), "imp_f", rows, undefined, limit);
    await upTo(2, want("First"));
    const result = await upTo(
      2,
      want("Second"),
      want("One Too Many"),
      want("First"),
      want("Middlemarch", "George Eliot"),
    );
    expect(result).toEqual({ matched: 1, kept: 1, already: 1, skipped: 0, full: 1, club: 0 });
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
    expect(
      shelfImportWords({ matched: 1, kept: 2, already: 0, skipped: 0, full: 0, club: 1 }),
    ).toEqual([
      "1 book added that you can read on Foxing.",
      "2 books added that Foxing does not carry, kept on your shelves.",
      "1 book you want to read sent to your club's want list.",
    ]);
  });
});
