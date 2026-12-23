import { env } from "cloudflare:test";
import { schema } from "@foxing/core";
import type * as W from "@foxing/types";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { api, post, seedChapters, seedClub } from "./reads-seed";
import { seedBook, db, seatOf, wipe } from "./test-api";

type Made = { poll: W.ReadPoll };
const options = (...ids: string[]) => ids.map((id) => ({ id, label: id.toUpperCase() }));
const vote = (pollId: string, user: string, ...ranks: string[]) =>
  post(`/polls/${pollId}/vote`, user, { ranks });
const close = (pollId: string, user = "lead") => post(`/polls/${pollId}/close`, user);

let clubId = "";
const poll = async (body: Partial<W.CreatePollInput>, user = "lead") =>
  post<Made>(`/reads/${clubId}/polls`, user, { title: "Next?", pollType: "single", ...body });
const page = async (user = "lead") =>
  (await api<W.BookClubMemberPage>(`/clubs/${clubId}`, { user })).body;
const shown = async (pollId: string, user = "lead") =>
  (await page(user)).polls.find((p) => p.id === pollId) as W.ReadPoll;

beforeEach(async () => {
  await wipe();
  await seedChapters("book", 3);
  await seedChapters("other", 2);
  clubId = await seedClub("ann", "bob", "cy");
});

describe("the one poll form", () => {
  it("takes real books as choices, under their own titles, each once", async () => {
    const made = await poll({
      options: [
        { id: "a", label: "typed", bookId: "book" },
        { id: "b", label: "typed", bookId: "other" },
      ],
    });
    expect(made.status).toBe(201);
    const [first] = made.body.poll.options;
    expect(first.label).not.toBe("typed");
    expect(first.book).toMatchObject({ slug: expect.any(String) });

    const twice = await poll({
      options: [
        { id: "a", label: "x", bookId: "book" },
        { id: "b", label: "y", bookId: "book" },
      ],
    });
    expect(twice.status).toBe(422);
    const unknown = await poll({
      options: [
        { id: "a", label: "x", bookId: "book" },
        { id: "b", label: "y", bookId: "nope" },
      ],
    });
    expect(unknown.status).toBe(404);
    // A reader's own upload is theirs alone: it is never offered to a club.
    await db()
      .update(schema.books)
      .set({ sourceType: "upload", addedBy: "lead" })
      .where(eq(schema.books.id, "other"));
    const upload = await poll({
      options: [
        { id: "a", label: "x", bookId: "book" },
        { id: "b", label: "y", bookId: "other" },
      ],
    });
    expect(upload.status).toBe(404);
  });

  it("counts a ranked poll in rounds and shows them once it is closed", async () => {
    const { body } = await poll({ pollType: "irv", options: options("a", "b", "c") });
    const id = body.poll.id;
    await vote(id, "lead", "a", "c");
    await vote(id, "ann", "a");
    await vote(id, "bob", "b", "c");
    await vote(id, "cy", "c", "b");
    // b and c tie for last; the later-listed goes first, and its ballot moves to b. Then a and b stand level: a tie.
    expect((await shown(id)).result).toBeNull();
    expect((await close(id)).status).toBe(200);
    const closed = await shown(id, "ann");
    expect(closed.result?.rounds).toHaveLength(2);
    expect(closed.result?.rounds[0].eliminatedId).toBe("c");
    expect(closed.result).toMatchObject({ winnerId: "a", isTie: true });
    // Who voted for what is never sent: a member gets their own ballot and the counts.
    expect(closed.myVote).toEqual(["a"]);
    expect(JSON.stringify(closed)).not.toContain("bob");
  });

  it("lets a ballot pick several, up to the poll's number, each counted once", async () => {
    const { body } = await poll({ maxChoices: 2, options: options("a", "b", "c") });
    const id = body.poll.id;
    expect((await vote(id, "ann", "a", "b", "c")).status).toBe(422);
    expect((await vote(id, "ann", "a", "a")).status).toBe(422);
    await vote(id, "ann", "a", "b");
    await vote(id, "bob", "b", "c");
    expect((await shown(id)).tallies).toEqual({ a: 1, b: 2, c: 1 });
    await close(id);
    expect((await shown(id)).result).toMatchObject({ winnerId: "b", isTie: false });

    // Pick several is not a ranked poll, and never allows more picks than there are choices.
    const ranked = await poll({ pollType: "irv", maxChoices: 2, options: options("a", "b", "c") });
    expect(ranked.status).toBe(422);
    expect((await poll({ maxChoices: 3, options: options("a", "b") })).status).toBe(422);
    expect((await poll({ maxChoices: 2, options: options("a", "b") })).status).toBe(201);
  });

  it("stops taking votes at its closing time and refuses a time already past", async () => {
    expect((await poll({ options: options("a", "b"), closesAt: Date.now() - 1000 })).status).toBe(
      422,
    );
    const { body } = await poll({ options: options("a", "b"), closesAt: Date.now() + 60_000 });
    expect(body.poll).toMatchObject({ isClosed: false, closesAt: expect.any(Number) });
    expect((await vote(body.poll.id, "ann", "a")).status).toBe(200);
    // Past its time, before any sweep has marked it closed.
    await db()
      .update(schema.clubPolls)
      .set({ closesAt: new Date(Date.now() - 1000) })
      .where(eq(schema.clubPolls.id, body.poll.id));
    expect((await vote(body.poll.id, "bob", "a")).status).toBe(409);
  });

  it("keeps a date choice's moment for the meeting it leads to", async () => {
    const startsAt = Date.now() + 7 * 86_400_000;
    const { body } = await poll({
      options: [
        { id: "a", label: "Thursday", startsAt },
        { id: "b", label: "Friday", startsAt: startsAt + 86_400_000 },
      ],
    });
    await vote(body.poll.id, "ann", "a");
    await close(body.poll.id);
    const { options: choices, result } = await shown(body.poll.id);
    expect(choices.find((o) => o.id === result?.winnerId)?.startsAt).toBe(startsAt);
  });
});

describe("the winner starts the book", () => {
  const books = [
    { id: "a", label: "x", bookId: "book" },
    { id: "b", label: "y", bookId: "other" },
  ];

  it("starts the club reading the winning book when the poll closes, every member seated", async () => {
    const { body } = await poll({ options: books }, "ann");
    await vote(body.poll.id, "ann", "b");
    await vote(body.poll.id, "bob", "b");
    await vote(body.poll.id, "cy", "a");
    // Any member may start a poll and close their own; the read is still led by the club's leader.
    expect((await close(body.poll.id, "ann")).status).toBe(200);
    const after = await page("ann");
    expect(after.polls[0].started).toMatchObject({ title: expect.any(String) });
    expect(after.club.reading).toHaveLength(1);
    const readId = after.club.reading[0].id;
    for (const user of ["ann", "bob", "cy"])
      expect((await seatOf(readId, user))?.status).toBe("active");
  });

  it("reads the chapters of a winner nobody has opened yet from its stored files", async () => {
    const file = (path: string, body: string) => env.MEDIA.put(`reader/fresh-book/${path}`, body);
    await file(
      "META-INF/container.xml",
      `<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>`,
    );
    await file(
      "c.opf",
      `<package><metadata><dc:title>Fresh</dc:title></metadata>
       <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
       <item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest>
       <spine><itemref idref="c1"/></spine></package>`,
    );
    await file(
      "nav.xhtml",
      `<html><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">The Fox Wakes</a></li></ol></nav></body></html>`,
    );
    await file("c1.xhtml", `<html><body><p>${"word ".repeat(300)}</p></body></html>`);
    await seedBook("fresh", { slug: "fresh-book", epubUrl: "/fresh.epub" });

    const { body } = await poll({
      options: [
        { id: "a", label: "x", bookId: "fresh" },
        { id: "b", label: "y", bookId: "other" },
      ],
    });
    await vote(body.poll.id, "ann", "a");
    await close(body.poll.id);
    const { reading } = (await page("ann")).club;
    const chapters = await db()
      .select({
        bookId: schema.bookChapters.bookId,
        title: schema.bookChapters.title,
        href: schema.bookChapters.href,
      })
      .from(schema.readChapters)
      .innerJoin(schema.bookChapters, eq(schema.bookChapters.id, schema.readChapters.chapterId))
      .where(eq(schema.readChapters.clubId, reading[0].id));
    expect(chapters).toEqual([{ bookId: "fresh", title: "The Fox Wakes", href: "c1.xhtml" }]);
  });

  it("starts nothing on a tie, and lets a leader start one of the tied books, once", async () => {
    const { body } = await poll({ options: books });
    const id = body.poll.id;
    await vote(id, "ann", "a");
    await vote(id, "bob", "b");
    const start = (user: string, bookId: string) =>
      post(`/clubs/${clubId}/reads`, user, { bookId, fromPollId: id });
    expect((await start("lead", "book")).status).toBe(409);
    await close(id);
    expect((await shown(id)).started).toBeNull();
    expect((await page()).club.reading).toEqual([]);

    expect((await start("ann", "book")).status).toBe(403);
    // Pressed twice at once: one read.
    const both = await Promise.all([start("lead", "book"), start("lead", "book")]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await shown(id)).started).toMatchObject({ id: expect.any(String) });
    expect((await page()).club.reading).toHaveLength(1);
    expect((await start("lead", "other")).status).toBe(409);
  });

  it("starts nothing for a poll in a read, or one whose winner is not a book", async () => {
    const { body } = await poll({ options: options("a", "b") });
    await vote(body.poll.id, "ann", "a");
    await close(body.poll.id);
    expect((await page()).club.reading).toEqual([]);

    // A read's own poll: its winner is a book, and still nothing new starts.
    const read = await post<{ read: { id: string } }>(`/clubs/${clubId}/reads`, "lead", {
      bookId: "book",
    });
    const readId = read.body.read.id;
    const asked = await post<Made>(`/reads/${readId}/polls`, "lead", {
      title: "Again?",
      pollType: "single",
      options: books,
    });
    await vote(asked.body.poll.id, "ann", "b");
    await close(asked.body.poll.id);
    expect((await page()).club.reading).toHaveLength(1);
  });
});
