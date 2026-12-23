import type * as W from "@foxing/types";
import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, post, seedChapters, seedClub } from "./reads-seed";
import { seedUser, db, wipe } from "./test-api";

let clubId = "";
let readId = "";
// The clock stands in mid-year, so nothing here falls into the year before or after.
const YEAR = 2026;

const finish = (user: string, chapter: number) =>
  api(`/books/book/chapters/book-${chapter}/finished`, { method: "PUT", user });
/** A passage shared with the read, straight to the table: who may write where is the notes suite's to prove. */
const share = (id: string, userId: string, chapter: number, at: number, extra = {}) =>
  db()
    .insert(schema.annotations)
    .values({
      id,
      userId,
      bookId: "book",
      clubId: readId,
      chapterId: `book-${chapter}`,
      type: "highlight",
      visibility: "club",
      selectedText: `Line ${id}`,
      locator: { href: `ch-book-${chapter}.xhtml`, locations: { progression: at } } as never,
      ...extra,
    });
const copy = (user: string) => api<W.ReadKeepsake>(`/reads/${readId}/keepsake`, { user });
const year = (user: string, of = YEAR) => api<W.ClubYear>(`/clubs/${clubId}/year/${of}`, { user });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(YEAR, 5, 15, 12) });
  await wipe();
  await seedChapters("book", 3);
  clubId = await seedClub("ann", "bob");
  const made = await post<{ read: W.ReadCard }>(`/clubs/${clubId}/reads`, "lead", {
    bookId: "book",
  });
  readId = made.body.read.id;
});

afterEach(() => void vi.useRealTimers());

describe("a read's own copy", () => {
  it("holds everyone's shared notes in book order, only for the chapters this reader has finished", async () => {
    await share("late", "ann", 1, 0.9);
    await share("early", "bob", 1, 0.1, { body: "Why here?" });
    await share("answer", "ann", 1, 0, { parentId: "early", type: "comment", body: "Because." });
    await share("two", "ann", 2, 0.5);
    await share("gone", "bob", 1, 0.5, { removedAt: new Date() });
    await share("held", "bob", 1, 0.6, { heldAt: new Date() });
    await finish("ann", 1);

    const { body, status } = await copy("ann");
    expect(status).toBe(200);
    expect(body.book.title).toBeTruthy();
    expect(body.chapters.map((c) => c.title)).toEqual(["Chapter 1"]);
    // Book order, an answer under its note, nothing taken down or still waiting for a look.
    expect(body.chapters[0].notes.map((n) => n.id)).toEqual(["early", "answer", "late"]);
    expect(body.chapters[0].notes[0]).toMatchObject({ quote: "Line early", body: "Why here?" });
    expect(body.closed).toBe(2);
    expect(body.people).toEqual(["ann", "bob"]);

    // Bob has finished nothing, so nothing is shown to him yet; a stranger has no copy at all.
    expect((await copy("bob")).body.chapters).toEqual([]);
    await seedUser("out");
    expect((await copy("out")).status).toBe(404);
  });
});

describe("a book club's year", () => {
  it("counts the year's books, meetings, talk and notes, and names what stood out", async () => {
    await share("liked", "ann", 1, 0.2);
    await share("plain", "bob", 1, 0.3);
    await db()
      .insert(schema.reactions)
      .values(
        ["lead", "bob"].map((userId) => ({
          userId,
          targetType: "annotation",
          targetId: "liked",
          kind: "like",
        })),
      );
    const threads = [
      { id: "t-chapter", clubId: readId, chapterId: "book-1", title: "Chapter 1" },
      { id: "t-long", clubId, chapterId: null, title: "Tea or coffee" },
      { id: "t-short", clubId, chapterId: null, title: "Hello" },
    ];
    await db()
      .insert(schema.clubThreads)
      .values(threads.map((t) => ({ ...t, authorId: "lead" })));
    const posts = { "t-chapter": 3, "t-long": 2, "t-short": 1 };
    for (const [threadId, n] of Object.entries(posts))
      await db()
        .insert(schema.clubPosts)
        .values(Array.from({ length: n }, () => ({ threadId, authorId: "ann", content: "x" })));
    await db()
      .insert(schema.clubMeetings)
      .values([
        { clubId, createdBy: "lead", title: "Held", meetingDate: new Date(Date.now() - 3_600_000) },
        {
          clubId,
          createdBy: "lead",
          title: "Ahead",
          meetingDate: new Date(Date.now() + 3_600_000),
        },
      ]);

    await finish("ann", 1);
    const { body, status } = await year("ann");
    expect(status).toBe(200);
    expect(body).toMatchObject({
      year: YEAR,
      members: 3,
      meetings: 1,
      posts: 6,
      notes: 2,
      mostArgued: { chapterId: "book-1", chapterTitle: "Chapter 1", posts: 3 },
      longestThread: { id: "t-long", posts: 2 },
      bestQuote: { hidden: false, quote: "Line liked", by: "ann", likes: 2 },
    });
    expect(body.books).toHaveLength(1);
    expect(body.books[0]).toMatchObject({ finished: false, book: { id: "book" } });

    // The line is in a chapter bob has not finished: he is told so, and not shown it.
    expect((await year("bob")).body.bestQuote).toEqual({ hidden: true });
    // Nobody is named to someone who blocked them, and a discussion still waiting for a look is named to nobody.
    await db().insert(schema.blocks).values({ blockerId: "bob", blockedId: "lead" });
    expect((await year("bob")).body.longestThread).toBeNull();
    await db().insert(schema.blocks).values({ blockerId: "lead", blockedId: "ann" });
    await finish("lead", 1);
    expect((await year("lead")).body.bestQuote).toBeNull();
    await db()
      .update(schema.clubThreads)
      .set({ heldAt: new Date() })
      .where(eq(schema.clubThreads.id, "t-long"));
    expect((await year("ann")).body.longestThread).toMatchObject({ id: "t-short" });
    // With no year named it is this one, and there is none after it.
    expect((await api<W.ClubYear>(`/clubs/${clubId}/year`, { user: "ann" })).body).toMatchObject({
      year: YEAR,
      thisYear: YEAR,
    });
    expect((await year("ann", YEAR + 1)).status).toBe(404);
    // Last year the club did not exist; a stranger sees no year at all.
    expect((await year("ann", YEAR - 1)).body).toMatchObject({
      books: [],
      posts: 0,
      bestQuote: null,
    });
    await seedUser("out");
    expect((await year("out")).status).toBe(404);
  });
});
