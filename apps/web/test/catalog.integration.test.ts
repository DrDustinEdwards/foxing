import { env } from "cloudflare:test";
import { catalogRepo, companionRepo, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, seedBook, wipe } from "./test-api";

async function seed() {
  const d = db();
  await d.insert(schema.books).values([
    {
      slug: "the-brothers-karamazov-dostoyevsky",
      title: "The Brothers Karamazov",
      author: "Fyodor Dostoyevsky",
      authorSlug: "fyodor-dostoyevsky",
      source: "gutenberg",
      sourceType: "catalog",
      language: "en",
      epubUrl: "https://epubs.foxing.app/karamazov.epub",
      coverUrl: "https://covers.foxing.app/karamazov.jpg",
      subjects: ["fiction", "russian literature", "philosophy"],
      publicationYear: 1880,
      wordCount: 364000,
    },
    {
      slug: "pride-and-prejudice-austen",
      title: "Pride and Prejudice",
      author: "Jane Austen",
      authorSlug: "jane-austen",
      source: "gutenberg",
      sourceType: "catalog",
      language: "en",
      epubUrl: "https://epubs.foxing.app/pride.epub",
      subjects: ["fiction", "romance"],
      publicationYear: 1813,
      wordCount: 122000,
    },
    {
      slug: "a-modern-community-title",
      title: "A Modern Community Title",
      author: "Some Author",
      authorSlug: "some-author",
      source: "google_books",
      sourceType: "community",
      language: "en",
      subjects: ["fiction"],
    },
  ]);
  const [karamazov] = await d
    .select({ id: schema.books.id })
    .from(schema.books)
    .where(eq(schema.books.slug, "the-brothers-karamazov-dostoyevsky"));
  await d.insert(schema.bookAwards).values({
    bookId: karamazov.id,
    awardSlug: "nobel-prize",
    awardName: "Nobel Prize in Literature",
    year: 1880,
    distinction: "winner",
    scope: "international",
  });
}

describe("catalog search", () => {
  beforeEach(async () => {
    await wipe();
    await seed();
  });

  it("finds a book by exact author (strict FTS)", async () => {
    const res = await catalogRepo.searchCatalog(db(), "Dostoyevsky");
    expect(res.fuzzy).toBe(false);
    expect(res.books.map((b) => b.slug)).toContain("the-brothers-karamazov-dostoyevsky");
  });

  it("returns the right book for a MISSPELLED author via the fuzzy fallback", async () => {
    const res = await catalogRepo.searchCatalog(db(), "Dostoevski");
    expect(res.fuzzy).toBe(true);
    expect(res.books[0]?.slug).toBe("the-brothers-karamazov-dostoyevsky");
  });

  it("keeps the closest books to one short list, however many share letters with the query", async () => {
    for (let i = 0; i < 12; i++) await seedBook(`gothic-${i}`, { title: `Gothic Tales ${i}` });
    const res = await catalogRepo.searchCatalog(db(), "Gothik", { page: 2 });
    expect(res).toMatchObject({ fuzzy: true, total: 8, page: 1, pageCount: 1 });
    expect(res.books).toHaveLength(8);
  });

  it("finds a title by a word too short for the index, and clamps a page past the end", async () => {
    await seedBook("oz", { title: "The Wizard of Oz", author: "L. Frank Baum" });
    const oz = await catalogRepo.searchCatalog(db(), "Oz", { page: 9 });
    expect(oz).toMatchObject({ total: 1, page: 1, pageCount: 1, fuzzy: false });
    expect(oz.books.map((b) => b.title)).toEqual(["The Wizard of Oz"]);
    expect((await catalogRepo.suggest(db(), "of")).map((b) => b.id)).toEqual(["oz"]);
    expect((await catalogRepo.searchCatalog(db(), "zz")).books).toEqual([]);
  });

  it("finds a book by who is in it, after books named for the word, and follows the description as it changes", async () => {
    const pride = (await catalogRepo.searchCatalog(db(), "pride")).books[0].id;
    const describe = (content: string) =>
      companionRepo.upsertCachedAction(db(), pride, "book_description", content, "test");
    const slugs = async (q: string) =>
      (await catalogRepo.searchCatalog(db(), q)).books.map((b) => b.slug);
    await describe("Elizabeth Bennet and Fitzwilliam Darcy clash.");
    await seedBook("darcy", { title: "Darcy", author: "A. Writer", slug: "darcy" });
    await seedBook("darcys", { title: "The Darcysons", author: "A. Writer", slug: "darcysons" });

    expect(await slugs("Mr. Darcy")).toEqual(["darcy", "pride-and-prejudice-austen", "darcysons"]);
    expect(await slugs("austen bennet")).toEqual(["pride-and-prejudice-austen"]);
    expect((await catalogRepo.suggest(db(), "elizabeth ben")).map((b) => b.id)).toEqual([pride]);

    // Only the description is read, and the current one.
    await companionRepo.upsertCachedAction(db(), pride, "author_bio", "Born in Steventon.", "test");
    expect((await catalogRepo.searchCatalog(db(), "steventon")).fuzzy).toBe(true);
    await describe("");
    expect(await slugs("Darcy")).toEqual(["darcy", "darcysons"]);
  });

  it("ranks the book whose title is the query first, a leading article aside", async () => {
    // As on the live site: the rival says the word again in a short description, the book itself has a long one that never does.
    const book = async (id: string, title: string, slug: string, about: string) => {
      await seedBook(id, { title, slug });
      await companionRepo.upsertCachedAction(db(), id, "book_description", about, "test");
    };
    const long = "A family moves to the city and waits there for news. ".repeat(40);
    await book("female", "The Female Persuasion", "female-persuasion", "Persuasion, persuasion.");
    await book("novel", "Persuasion", "persuasion", long);
    await book("sequel", "Castle Keep", "castle-keep", "Castle, castle.");
    await book("castle", "The Castle", "castle", long);

    const firsts = async (q: string) => [
      (await catalogRepo.searchCatalog(db(), q)).books[0].slug,
      (await catalogRepo.suggest(db(), q))[0].slug,
    ];
    expect(await firsts("PERSUASION")).toEqual(["persuasion", "persuasion"]);
    expect(await firsts("castle")).toEqual(["castle", "castle"]);
  });

  it("excludes community books from search", async () => {
    const res = await catalogRepo.searchCatalog(db(), "Community");
    expect(res.books).toHaveLength(0);
  });

  it("narrows results by the era and genre filters without losing the FTS match", async () => {
    const inEra = await catalogRepo.searchCatalog(db(), "pride", { era: "1800-1849" });
    expect(inEra.books.map((b) => b.slug)).toEqual(["pride-and-prejudice-austen"]);
    const outOfEra = await catalogRepo.searchCatalog(db(), "pride", { era: "pre-1800" });
    expect(outOfEra.books).toHaveLength(0);
    expect(outOfEra.total).toBe(0);
    const romance = await catalogRepo.searchCatalog(db(), "pride", { subject: "romance" });
    expect(romance.books.map((b) => b.slug)).toEqual(["pride-and-prejudice-austen"]);
    const philosophy = await catalogRepo.searchCatalog(db(), "pride", { subject: "philosophy" });
    expect(philosophy.books).toHaveLength(0);
  });

  // The catalog import once loaded books with INSERT OR REPLACE: a new rowid each time and no delete trigger.
  it("lists a book once after it is replaced, renamed or deleted", async () => {
    const replace = env.DB.prepare(
      "INSERT OR REPLACE INTO books SELECT * FROM books WHERE slug = 'pride-and-prejudice-austen'",
    );
    await replace.run();
    await replace.run();
    expect((await catalogRepo.searchCatalog(db(), "prejudice")).total).toBe(1);
    await env.DB.prepare(
      "UPDATE books SET title = 'Persuasion' WHERE slug = 'pride-and-prejudice-austen'",
    ).run();
    expect((await catalogRepo.searchCatalog(db(), "persuasion")).total).toBe(1);
    await db().delete(schema.books).where(eq(schema.books.slug, "pride-and-prejudice-austen"));
    for (const index of ["books_search", "books_words"]) {
      const rows = await env.DB.prepare(`SELECT book_id FROM ${index}`).all();
      expect(rows.results, index).toHaveLength(2);
    }
  });
});

describe("author search + starter set", () => {
  beforeEach(async () => {
    await wipe();
    await seed();
  });

  it("finds catalog authors by name substring, ranked by book count", async () => {
    for (const [id, author] of [
      ["a1", "Caroline Austen"],
      ["a2", "Jane Austen"],
    ])
      await seedBook(id, { author, authorSlug: author.toLowerCase().replace(" ", "-") });
    const hits = await catalogRepo.searchAuthors(db(), "austen");
    expect(hits).toEqual([
      { author: "Jane Austen", authorSlug: "jane-austen", bookCount: 2 },
      { author: "Caroline Austen", authorSlug: "caroline-austen", bookCount: 1 },
    ]);
  });

  it("counts an author's books in the database, not from the page it lists", async () => {
    await seedBook("a2", { author: "Jane Austen", authorSlug: "jane-austen" });
    expect(await catalogRepo.getAuthor(db(), "jane-austen")).toMatchObject({ bookCount: 2 });
    expect(await catalogRepo.listBooksByAuthorSlug(db(), "jane-austen", 1)).toHaveLength(1);
    expect(await catalogRepo.countBooksByAuthorSlug(db(), "jane-austen")).toMatchObject({
      bookCount: 2,
    });
  });

  it("finds an accented name typed with or without its accents", async () => {
    await seedBook("z1", { author: "Émile Zola", authorSlug: "emile-zola" });
    for (const q of ["émile", "Emile Zola", "ÉMILE"])
      expect((await catalogRepo.searchAuthors(db(), q)).map((a) => a.author)).toEqual([
        "Émile Zola",
      ]);
  });

  it("never surfaces community authors", async () => {
    const hits = await catalogRepo.searchAuthors(db(), "some author");
    expect(hits).toHaveLength(0);
  });

  it("returns award-winning, cover-bearing catalog books as the starter set", async () => {
    const starters = await catalogRepo.listStarterBooks(db(), 6);
    expect(starters.map((b) => b.slug)).toEqual(["the-brothers-karamazov-dostoyevsky"]);
  });
});

describe("catalog browse + detail", () => {
  beforeEach(async () => {
    await wipe();
    await seed();
  });

  it("lists only catalog books and derives readability", async () => {
    const res = await catalogRepo.listBooks(db());
    expect(res.total).toBe(2);
    expect(res.books.every((b) => b.readable)).toBe(true);
  });

  it("filters by era bucket", async () => {
    const res = await catalogRepo.listBooks(db(), { era: "1800-1849" });
    expect(res.books.map((b) => b.slug)).toEqual(["pride-and-prejudice-austen"]);
  });

  it("offers different short books on different days", async () => {
    for (let i = 0; i < 6; i++) await seedBook(`short-${i}`);
    await db().update(schema.books).set({ wordCount: 20_000 });
    const on = async (day: number) =>
      (await catalogRepo.listDayBooks(db(), day, 2, "short")).map((b) => b.id);
    expect(await on(1)).toEqual(await on(1));
    expect(new Set((await Promise.all([1, 2, 3, 4, 5].map(on))).flat()).size).toBeGreaterThan(2);
    // With no length asked the row is the catalog at any length, never a community book.
    await db()
      .update(schema.books)
      .set({ wordCount: 200_000 })
      .where(eq(schema.books.id, "short-0"));
    const any = (await catalogRepo.listDayBooks(db(), 1, 50)).map((b) => b.slug);
    expect(any).toContain("book-short-0");
    expect(any).not.toContain("a-modern-community-title");
    expect(await on(1)).not.toContain("short-0");
  });

  it("resolves a book by slug, including community books (noindex pages)", async () => {
    const community = await catalogRepo.getPublicBook(db(), "a-modern-community-title");
    expect(community?.sourceType).toBe("community");
  });

  it("resolves a book by its id or its slug in one read, an id match first", async () => {
    const bySlug = await catalogRepo.getBookByIdOrSlug(db(), "pride-and-prejudice-austen", null);
    expect(bySlug?.title).toBe("Pride and Prejudice");
    const byId = await catalogRepo.getBookByIdOrSlug(db(), bySlug!.id, null);
    expect(byId?.slug).toBe("pride-and-prejudice-austen");
    // A slug that happens to equal another book's id still finds the book with that id.
    const other = await catalogRepo.getPublicBook(db(), "the-brothers-karamazov-dostoyevsky");
    await db().update(schema.books).set({ slug: other!.id }).where(eq(schema.books.id, bySlug!.id));
    expect((await catalogRepo.getBookByIdOrSlug(db(), other!.id, null))?.id).toBe(other!.id);
    expect(await catalogRepo.getBookByIdOrSlug(db(), "no-such-book", null)).toBeNull();
  });
});

describe("today's pick (botm -> staff pick fallback)", () => {
  beforeEach(async () => {
    await wipe();
    await seed();
  });

  it("returns null when neither a published BOTM nor a staff pick exists", async () => {
    expect(await catalogRepo.getTodaysPick(db())).toBeNull();
  });

  it("falls back to a staff pick when BOTM is unpublished", async () => {
    const d = db();
    const [pride] = await d
      .select({ id: schema.books.id })
      .from(schema.books)
      .where(eq(schema.books.slug, "pride-and-prejudice-austen"));
    await d
      .update(schema.books)
      .set({ isStaffPick: true, staffPickNote: "A perfect first classic." })
      .where(eq(schema.books.id, pride.id));

    const pick = await catalogRepo.getTodaysPick(d);
    expect(pick?.source).toBe("staff");
    expect(pick?.book.slug).toBe("pride-and-prejudice-austen");
    expect(pick?.note).toBe("A perfect first classic.");
  });

  it("prefers a published BOTM over a staff pick", async () => {
    const d = db();
    const [karamazov] = await d
      .select({ id: schema.books.id })
      .from(schema.books)
      .where(eq(schema.books.slug, "the-brothers-karamazov-dostoyevsky"));
    const [pride] = await d
      .select({ id: schema.books.id })
      .from(schema.books)
      .where(eq(schema.books.slug, "pride-and-prejudice-austen"));
    await d.update(schema.books).set({ isStaffPick: true }).where(eq(schema.books.id, pride.id));
    await d.insert(schema.bookOfTheMonth).values({
      bookId: karamazov.id,
      year: 2026,
      month: 7,
      isPublished: true,
      curatorNote: "The month's pick.",
    });

    const pick = await catalogRepo.getTodaysPick(d);
    expect(pick?.source).toBe("botm");
    expect(pick?.book.slug).toBe("the-brothers-karamazov-dostoyevsky");
  });
});

describe("more like this", () => {
  beforeEach(wipe);

  it("gives a book the same handful every time, never itself", async () => {
    // One row at a time: twelve in one statement pass D1's limit of 100 bound values.
    for (let i = 0; i < 12; i++)
      await db()
        .insert(schema.books)
        .values({
          slug: `mystery-${i}`,
          title: `Mystery ${i}`,
          author: "A. Writer",
          source: "gutenberg",
          sourceType: "catalog",
          language: "en",
          coverUrl: `https://covers.foxing.app/mystery-${i}.jpg`,
          subjects: ["mystery"],
        });
    const book = await catalogRepo.getPublicBook(db(), "mystery-0");
    if (!book) throw new Error("no book");
    const slugs = async () => (await catalogRepo.getRelatedBooks(db(), book)).map((b) => b.slug);
    const first = await slugs();
    expect(first).toHaveLength(6);
    expect(first).not.toContain("mystery-0");
    for (let i = 0; i < 6; i++) expect(await slugs()).toEqual(first);
  });
});

describe("journal tags + archive", () => {
  beforeEach(async () => {
    await wipe();
    await db()
      .insert(schema.journalPosts)
      .values([
        {
          title: "On Dostoyevsky",
          slug: "on-dostoyevsky",
          content: "...",
          excerpt: "A close reading -- slowly.",
          tags: ["russian-literature", "philosophy"],
          isPublished: true,
          publishedAt: new Date("2026-01-15"),
        },
        {
          title: "Austen's Wit",
          slug: "austens-wit",
          content: "...",
          excerpt: "On comedy of manners.",
          tags: ["romance"],
          isPublished: true,
          publishedAt: new Date("2026-02-01"),
        },
        {
          title: "Draft in progress",
          slug: "draft-in-progress",
          content: "...",
          tags: ["romance"],
          isPublished: false,
        },
      ]);
  });

  it("draws an excerpt's typed dash, as the post's own text does", async () => {
    const { posts } = await catalogRepo.listPublishedPosts(db());
    expect(posts.at(-1)?.excerpt).toBe("A close reading — slowly.");
  });

  it("gives the feed what the lists show: the dash drawn, a hidden date left out, newest first", async () => {
    await db()
      .update(schema.journalPosts)
      .set({ showPublishedAt: false })
      .where(eq(schema.journalPosts.slug, "austens-wit"));
    const feed = await catalogRepo.listRssPosts(db());
    expect(feed.map((p) => [p.slug, p.excerpt, p.publishedAt])).toEqual([
      ["austens-wit", "On comedy of manners.", null],
      ["on-dostoyevsky", "A close reading — slowly.", new Date("2026-01-15")],
    ]);
  });

  it("finds the book a post is about from the first book its text links to that no earlier post shows", async () => {
    await seed();
    const linked =
      "A [shop](/bookshop) first. Start with [the book](/book/the-brothers-karamazov-dostoyevsky), then [another](/books/none).";
    await db()
      .update(schema.journalPosts)
      .set({ content: linked })
      .where(eq(schema.journalPosts.slug, "on-dostoyevsky"));
    // A post that links no book, and one whose first link is to no book in the catalog (none held, or a reader's own upload), show no painting.
    await db()
      .update(schema.books)
      .set({ sourceType: "upload", coverUrl: "https://covers.foxing.app/private.jpg" })
      .where(eq(schema.books.slug, "pride-and-prejudice-austen"));
    const post = (slug: string, book: string) => ({
      title: slug,
      slug,
      content: `See [it](/books/${book}).`,
      isPublished: true,
    });
    await db()
      .insert(schema.journalPosts)
      .values([
        post("gone", "none"),
        post("private", "pride-and-prejudice-austen"),
        // A second post about a book an earlier one already shows takes no painting: a page never shows one twice.
        post("again", "the-brothers-karamazov-dostoyevsky"),
      ]);
    const books = await catalogRepo.postBooks(db(), [
      "on-dostoyevsky",
      "austens-wit",
      "gone",
      "private",
      "again",
    ]);
    expect([...books]).toEqual([
      [
        "on-dostoyevsky",
        { title: "The Brothers Karamazov", coverUrl: "https://covers.foxing.app/karamazov.jpg" },
      ],
    ]);
  });

  it("counts tags across published posts only", async () => {
    const tags = await catalogRepo.listTags(db());
    expect(tags).toEqual(
      expect.arrayContaining([
        { tag: "russian-literature", count: 1 },
        { tag: "philosophy", count: 1 },
        { tag: "romance", count: 1 },
      ]),
    );
  });

  it("lists published posts by tag, newest first, excluding drafts", async () => {
    const post = (slug: string, day: string) => ({
      title: slug,
      slug,
      content: "...",
      tags: ["romance"],
      isPublished: true,
      publishedAt: new Date(day),
    });
    await db()
      .insert(schema.journalPosts)
      .values([post("newer", "2026-03-01"), post("older", "2025-01-01")]);
    const result = await catalogRepo.listPostsByTag(db(), "romance");
    expect(result.posts.map((p) => p.slug)).toEqual(["newer", "austens-wit", "older"]);
    expect(result.posts[1].publishedAt).toEqual(new Date("2026-02-01"));
  });
});

describe("journal series", () => {
  beforeEach(wipe);

  it("lists a series' live parts in reading order, an unnumbered part last", async () => {
    const part = (slug: string, seriesPart: number | null, isPublished = true) => ({
      title: slug,
      slug,
      content: "...",
      series: "Reading Middlemarch",
      seriesPart,
      isPublished,
      publishedAt: new Date("2026-03-01"),
    });
    await db()
      .insert(schema.journalPosts)
      .values([
        part("afterword", null),
        part("part-two", 2),
        part("part-one", 1),
        part("draft", 3, false),
      ]);
    const parts = await catalogRepo.listJournalSeriesParts(db(), "Reading Middlemarch");
    expect(parts.map((p) => p.slug)).toEqual(["part-one", "part-two", "afterword"]);
  });
});

describe("the Chrome extension's list", () => {
  beforeEach(async () => {
    await wipe();
    await seed();
  });

  it("lists what Foxing has the text of, and what a club picked or an award went to", async () => {
    const d = db();
    const [community] = await d
      .select({ id: schema.books.id })
      .from(schema.books)
      .where(eq(schema.books.slug, "a-modern-community-title"));
    const [pride] = await d
      .select({ id: schema.books.id })
      .from(schema.books)
      .where(eq(schema.books.slug, "pride-and-prejudice-austen"));
    await seedBook("mine", { title: "My Own File", sourceType: "upload", addedBy: null });
    await d
      .insert(schema.externalBookClubs)
      .values({ id: "reese", slug: "reese", name: "Reese's Book Club", shortName: "Reese" });
    await d.insert(schema.externalBookClubPicks).values([
      { clubId: "reese", bookId: community.id, pickYear: 2026, pickMonth: 1 },
      { clubId: "reese", bookId: pride.id, pickYear: 2026, pickMonth: 2, isPublished: false },
    ]);
    await d.insert(schema.bookAwards).values({
      bookId: pride.id,
      awardSlug: "pulitzer-fiction",
      awardName: "Pulitzer Prize for Fiction",
      year: 1929,
      distinction: "winner",
      scope: "work",
    });

    const books = await catalogRepo.listExtensionBooks(d);
    expect(books).toEqual([
      {
        slug: "a-modern-community-title",
        title: "A Modern Community Title",
        author: "Some Author",
        free: false,
        marks: ["Reese's Book Club pick"],
      },
      {
        slug: "pride-and-prejudice-austen",
        title: "Pride and Prejudice",
        author: "Jane Austen",
        free: true,
        // The pick was never published, and Karamazov's Nobel is its author's, not the book's.
        marks: ["Pulitzer Prize for Fiction, 1929"],
      },
      {
        slug: "the-brothers-karamazov-dostoyevsky",
        title: "The Brothers Karamazov",
        author: "Fyodor Dostoyevsky",
        free: true,
        marks: [],
      },
    ]);
  });
});
