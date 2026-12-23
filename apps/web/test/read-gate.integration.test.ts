import { env } from "cloudflare:test";
import {
  bookAccess,
  bookIndexCut,
  bookChapterList,
  canOpenBookFile,
  createDb,
  gateAnswers,
  readGate,
  schema,
} from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { NOW, ago, markChapter, seedPeople, seedRelease as release } from "./read-fixture";
import { seedBook } from "./test-api";

const db = () => createDb(env.DB);
const HOUR = 3_600_000;

describe("the gate's table", () => {
  const seat = { classic: false, leads: false, seat: true, finished: false, revealed: false };

  it("answers each row of the table", () => {
    expect(gateAnswers({ ...seat, leads: true, open: false })).toEqual({
      text: true,
      guidance: true,
      group: true,
      write: true,
    });
    expect(gateAnswers({ ...seat, open: false })).toEqual({
      text: false,
      guidance: false,
      group: false,
      write: false,
    });
    expect(gateAnswers({ ...seat, open: true })).toEqual({
      text: true,
      guidance: true,
      group: false,
      write: true,
    });
    expect(gateAnswers({ ...seat, open: true, revealed: true }).group).toBe(true);
    expect(gateAnswers({ ...seat, open: true, finished: true }).group).toBe(true);
    expect(gateAnswers({ ...seat, seat: false, open: true, finished: true })).toEqual({
      text: false,
      guidance: false,
      group: false,
      write: false,
    });
  });

  it("never holds back a classic's text, and holds back everything else about a closed chapter", () => {
    expect(gateAnswers({ ...seat, classic: true, open: false, finished: true })).toEqual({
      text: true,
      guidance: false,
      group: false,
      write: false,
    });
    expect(gateAnswers({ ...seat, classic: true, seat: false, open: true }).text).toBe(true);
  });

  it("lets nobody write in a canceled read", () => {
    expect(gateAnswers({ ...seat, open: true, finished: true, closed: true }).write).toBe(false);
    expect(gateAnswers({ ...seat, leads: true, open: true, closed: true }).write).toBe(false);
  });
});

describe("the gate on stored reads (local D1)", () => {
  beforeEach(() => seedPeople(["writer", "co", "reader", "late", "gone", "stranger"]));
  const seedRelease = (read: Partial<typeof schema.clubs.$inferInsert> = {}) =>
    release(
      [
        { userId: "reader" },
        { userId: "late", status: "past_due" },
        { userId: "gone", status: "ended" },
      ],
      read,
    );

  it("opens a chapter's text and guidance when it opens, and its talk when the reader finishes or reveals it", async () => {
    const [one, two, three] = await seedRelease();
    const before = (await readGate(db(), "reader", "read", NOW))!;
    expect(before.answers(one)).toEqual({ text: true, guidance: true, group: false, write: true });
    expect(before.answers(two)).toEqual({
      text: false,
      guidance: false,
      group: false,
      write: false,
    });
    expect(before.answers(three).text).toBe(false);

    await markChapter("reader", one, "finishedAt");
    await markChapter("late", one, "revealedAt");
    // A reveal of a chapter that has not opened opens nothing.
    await markChapter("late", two, "revealedAt");
    expect((await readGate(db(), "reader", "read", NOW))!.answers(one).group).toBe(true);
    const late = (await readGate(db(), "late", "read", NOW))!;
    expect(late.answers(one).group).toBe(true);
    expect(late.answers(two)).toEqual({ text: false, guidance: false, group: false, write: false });
  });

  it("gives the people leading a read everything, and a person without a seat nothing", async () => {
    const [, , three] = await seedRelease();
    for (const leader of ["writer", "co"]) {
      const gate = (await readGate(db(), leader, "read", NOW))!;
      expect(gate.leads).toBe(true);
      expect(gate.answers(three)).toEqual({ text: true, guidance: true, group: true, write: true });
    }
    for (const outsider of ["gone", "stranger", null]) {
      const gate = (await readGate(db(), outsider, "read", NOW))!;
      expect(gate.seat).toBe(false);
      expect(Object.values(gate.answers(three)).some(Boolean)).toBe(false);
    }
    expect(await readGate(db(), "reader", "no-such-read", NOW)).toBeNull();
  });

  it("keeps a draft to its leaders, and keeps a canceled read as it stood, to read only", async () => {
    const [one, two] = await seedRelease({ publishedAt: null });
    expect((await readGate(db(), "reader", "read", NOW))!.seat).toBe(false);
    expect(await bookAccess(db(), "reader", { ...BOOK })).toBeNull();
    expect((await readGate(db(), "co", "read", NOW))!.answers(two).text).toBe(true);

    await db()
      .update(schema.clubs)
      .set({ publishedAt: ago(48), cancelledAt: ago(1) });
    const later = new Date(NOW.getTime() + 72 * HOUR);
    const gate = (await readGate(db(), "reader", "read", later))!;
    expect(gate.answers(one)).toEqual({ text: true, guidance: true, group: false, write: false });
    // Chapter two's date has passed by now, but the read was canceled before it.
    expect(gate.answers(two).text).toBe(false);
  });

  it("holds back a chapter that is not ready, opens every ready one in a self-paced read, and takes writing from a muted reader", async () => {
    const [one, two, three] = await seedRelease();
    await db().update(schema.bookChapters).set({ status: "draft" });
    expect((await readGate(db(), "reader", "read", NOW))!.answers(one).text).toBe(false);
    expect(await bookAccess(db(), "reader", BOOK, NOW)).toEqual(new Set());

    await db().update(schema.bookChapters).set({ status: "ready" });
    await db().update(schema.clubs).set({ selfPaced: true });
    const gate = (await readGate(db(), "reader", "read", NOW))!;
    expect([one, two, three].map((id) => gate.answers(id).text)).toEqual([true, true, true]);

    // The read's general talk has no chapter: a seat reads it and writes in it, a muted reader only reads, a stranger neither.
    expect(gate).toMatchObject({ talk: true, post: true });
    expect(await readGate(db(), "stranger", "read", NOW)).toMatchObject({
      talk: false,
      post: false,
    });
    await db()
      .update(schema.clubMembers)
      .set({ mutedUntil: new Date(NOW.getTime() + HOUR) });
    expect(await readGate(db(), "reader", "read", NOW)).toMatchObject({ talk: true, post: false });
    expect((await readGate(db(), "reader", "read", NOW))!.answers(one)).toEqual({
      text: true,
      guidance: true,
      group: false,
      write: false,
    });
  });

  const BOOK = {
    id: "rel",
    sourceType: "release",
    addedBy: "writer",
    withdrawnBy: null,
    withdrawnAt: null,
    freeChapters: null,
    freeAfterDays: null,
  };

  it("opens a chapter outside the schedule with the scheduled chapter it comes before, or the last one", async () => {
    const [one, two, three] = await seedRelease();
    // A foreword before chapter 1 and an afterword after chapter 3, neither scheduled; chapter 2 leaves the schedule too.
    const [foreword, afterword] = (
      await db()
        .insert(schema.bookChapters)
        .values([
          { bookId: "rel", position: -1, title: "Foreword", href: "f.xhtml", isBody: false },
          { bookId: "rel", position: 3, title: "Afterword", href: "a.xhtml", isBody: false },
        ])
        .returning({ id: schema.bookChapters.id })
    ).map((c) => c.id);
    await db().delete(schema.readChapters).where(eq(schema.readChapters.chapterId, two));

    const gate = (await readGate(db(), "reader", "read", NOW))!;
    // The foreword follows chapter 1, which is open; chapter 2 and the afterword follow chapter 3, which has no date.
    expect(gate.answers(foreword)).toEqual({
      text: true,
      guidance: true,
      group: false,
      write: true,
    });
    expect([two, three, afterword].map((id) => gate.isOpen(id))).toEqual([false, false, false]);
    expect(gate.answers(afterword).text).toBe(false);
    expect(await bookAccess(db(), "reader", BOOK, NOW)).toEqual(new Set([foreword, one]));

    // Finishing the chapter it follows opens the foreword's shared notes as well.
    await markChapter("reader", one, "finishedAt");
    expect((await readGate(db(), "reader", "read", NOW))!.answers(foreword).group).toBe(true);
  });

  it("opens a release as far as a seat's chapters have opened, and to nobody else", async () => {
    const [one] = await seedRelease();
    expect(await bookAccess(db(), "writer", BOOK, NOW)).toBe("all");
    expect(await bookAccess(db(), "co", BOOK, NOW)).toBe("all");
    expect(await bookAccess(db(), "reader", BOOK, NOW)).toEqual(new Set([one]));
    expect(await bookAccess(db(), "late", BOOK, NOW)).toEqual(new Set([one]));
    for (const outsider of ["gone", "stranger", null])
      expect(await bookAccess(db(), outsider, BOOK, NOW)).toBeNull();

    // The chapter list is as long as the book the viewer holds.
    const book = (await db().select().from(schema.books))[0];
    const listed = async (viewer: string) =>
      (await bookChapterList(db(), undefined, viewer, book)).chapters.map((c) => c.id);
    expect(await listed("reader")).toEqual([one]);
    expect(await listed("writer")).toHaveLength(3);
    await expect(listed("stranger")).rejects.toThrow("Book not found.");

    expect(await canOpenBookFile(db(), "reader", "r_rel", "c0.xhtml", NOW)).toBe(true);
    expect(await canOpenBookFile(db(), "reader", "r_rel", "c1.xhtml", NOW)).toBe(false);
    expect(await canOpenBookFile(db(), "reader", "r_rel", "images/map.png", NOW)).toBe(true);
    // A page of text no chapter lists is not a picture: it goes to no seat.
    expect(await canOpenBookFile(db(), "reader", "r_rel", "extra.xhtml", NOW)).toBe(false);
    // The lists of chapters go to a seat cut down, never as stored.
    expect(await canOpenBookFile(db(), "reader", "r_rel", "manifest.json", NOW)).toBe(false);
    expect(await canOpenBookFile(db(), "writer", "r_rel", "manifest.json", NOW)).toBe(true);
    expect(await canOpenBookFile(db(), "stranger", "r_rel", "c0.xhtml", NOW)).toBe(false);
    expect(await canOpenBookFile(db(), null, "r_rel", "images/map.png", NOW)).toBe(false);
    expect(await canOpenBookFile(db(), "reader", "r_nothing", "c0.xhtml", NOW)).toBe(false);

    // Cut down: the seat's manifest names the open chapter and the pictures, and nothing of a chapter still closed.
    const manifest = {
      readingOrder: [{ href: "c0.xhtml" }, { href: "c1.xhtml" }, { href: "extra.xhtml" }],
      resources: [{ href: "images/map.png" }],
      toc: [{ href: "c0.xhtml", children: [{ href: "c1.xhtml#part" }] }],
    };
    expect((await bookIndexCut(db(), "reader", "r_rel", NOW))!(manifest)).toEqual({
      readingOrder: [{ href: "c0.xhtml" }],
      resources: [{ href: "images/map.png" }],
      toc: [{ href: "c0.xhtml", children: [] }],
    });
    expect((await bookIndexCut(db(), "writer", "r_rel", NOW))!(manifest)).toBe(manifest);
    for (const outsider of ["stranger", null])
      expect(await bookIndexCut(db(), outsider, "r_rel", NOW)).toBeNull();
  });

  it("closes a release to everyone when an admin withdraws it, and keeps it for its seats when the writer does", async () => {
    const [one] = await seedRelease();
    expect(await bookAccess(db(), "reader", { ...BOOK, withdrawnBy: "writer" }, NOW)).toEqual(
      new Set([one]),
    );
    for (const viewer of ["writer", "co", "reader"])
      expect(await bookAccess(db(), viewer, { ...BOOK, withdrawnBy: "admin" }, NOW)).toBeNull();
    await db().update(schema.books).set({ withdrawnAt: NOW, withdrawnBy: "admin" });
    expect((await readGate(db(), "writer", "read", NOW))!.answers(one).text).toBe(false);
    expect(await canOpenBookFile(db(), "writer", "r_rel", "c0.xhtml", NOW)).toBe(false);
  });

  it("keeps an upload its owner's alone, even from a seat in a read that names it", async () => {
    await seedBook("up", { slug: "u_up", sourceType: "upload", addedBy: "writer" });
    await db()
      .insert(schema.clubs)
      .values({
        id: "r2",
        name: "R",
        creatorId: "writer",
        currentBookId: "up",
        publishedAt: ago(1),
      });
    await db().insert(schema.clubMembers).values({ clubId: "r2", userId: "reader" });
    expect(await canOpenBookFile(db(), "writer", "u_up", "c0.xhtml", NOW)).toBe(true);
    expect(await canOpenBookFile(db(), "reader", "u_up", "c0.xhtml", NOW)).toBe(false);
    expect(await canOpenBookFile(db(), null, "u_up", "c0.xhtml", NOW)).toBe(false);
  });

  it("opens a classic to anyone and a listing's text to no one", async () => {
    await seedBook("classic");
    await seedBook("listing", { sourceType: "community", addedBy: "writer" });
    expect(await canOpenBookFile(db(), null, "book-classic", "c0.xhtml", NOW)).toBe(true);
    expect(await canOpenBookFile(db(), "writer", "book-listing", "c0.xhtml", NOW)).toBe(false);
  });
});
