// A reader says by hand where they are in a book Foxing holds no text for (PUT /library/:bookId/progress).
import { recordReadingSession, schema } from "@foxing/core";
import type { MyBookState, ReadingStats } from "@foxing/types";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, db, json, seedBook, seedUser, testApi, uploadBook, wipe } from "./test-api";

const put = (path: string, user: string, body: unknown) =>
  callApi(testApi(), path, { method: "PUT", user, body });
const shelve = (book: string, status: string, user = "lp_a") =>
  put(`/library/${book}`, user, { status });
const log = (book: string, body: unknown, user = "lp_a") =>
  put(`/library/${book}/progress`, user, body);
const state = (book: string, body: unknown) => json<MyBookState>(log(book, body));

/** Every reading session's pages, and the trips through the books. */
const pages = async () =>
  (await db().select().from(schema.readingSessions)).map((s) => s.pagesRead).sort((a, b) => a - b);
const trips = () => db().select().from(schema.readThroughs);
const stats = () => json<ReadingStats>(callApi(testApi(), "/stats", { user: "lp_a" }));

beforeEach(async () => {
  await wipe();
  await seedUser("lp_a");
  await seedUser("lp_b");
  const community = { source: "community", sourceType: "community" };
  await seedBook("paper", { ...community, pageCount: 384 });
  await seedBook("bare", community);
});

describe("progress said by hand", () => {
  it("turns a page into a percent, and counts only the pages read since the last time", async () => {
    await shelve("paper", "want");
    // The first place starts the book, as a page turned in Foxing's own reader does.
    expect(await state("paper", { page: 96 })).toMatchObject({
      status: "reading",
      progressPct: 25,
    });
    expect(await pages()).toEqual([96]);
    expect((await trips())[0]).toMatchObject({ progressPct: 25, finishedAt: null });

    expect((await state("paper", { page: 142 })).progressPct).toBeCloseTo((142 / 384) * 100);
    expect(await pages()).toEqual([46, 96]);

    // Going back is a correction: nothing is read, and the next pages count from there.
    expect((await state("paper", { page: 100 })).progressPct).toBeCloseTo((100 / 384) * 100);
    expect(await pages()).toEqual([46, 96]);
    await log("paper", { page: 150 });
    expect(await pages()).toEqual([46, 50, 96]);

    // The streak and the week's pages take it, as they take a session in the reader.
    const { streak, week } = await stats();
    expect(streak).toMatchObject({ currentStreak: 1, totalPagesRead: 192 });
    expect(week.at(-1)?.pages).toBe(192);
  });

  it("takes a percent for a book with no page count, as a day read with no pages", async () => {
    await shelve("bare", "reading");
    const refused = await log("bare", { page: 10 });
    expect(refused.status).toBe(422);
    expect((await json<{ detail: string }>(refused)).detail).toMatch(/how many pages/);

    expect((await state("bare", { percent: 40 })).progressPct).toBe(40);
    expect(await pages()).toEqual([0]);
    expect((await stats()).streak).toMatchObject({ currentStreak: 1, totalPagesRead: 0 });
  });

  it("counts every day in the run as a day read, whether or not it was timed", async () => {
    await shelve("bare", "reading");
    await recordReadingSession(db(), {
      userId: "lp_a",
      bookId: "bare",
      startedAt: new Date(Date.now() - 86_400_000),
      pagesRead: 0,
    });
    await log("bare", { percent: 40 });
    const { streak, week } = await stats();
    expect(streak.currentStreak).toBe(2);
    expect(week.map((d) => d.minutes)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(week.filter((d) => d.read)).toHaveLength(streak.currentStreak);
  });

  it("takes the minutes listened of an audiobook, out of its length", async () => {
    await shelve("paper", "reading");
    // Its length is not known until the reader says it.
    expect((await log("paper", { minutes: 30 })).status).toBe(422);
    expect(
      await state("paper", { format: "audiobook", audioMinutes: 600, minutes: 150 }),
    ).toMatchObject({ format: "audiobook", audioMinutes: 600, progressPct: 25 });
    // A quarter of the recording is a quarter of the book's pages.
    expect(await pages()).toEqual([96]);
    expect((await log("paper", { minutes: 601 })).status).toBe(422);
  });

  it("keeps the reader's own page count, format, and length, and uses them", async () => {
    await shelve("paper", "want");
    // What a reader says of their copy alone starts nothing.
    expect(await state("paper", { pageCountOverride: 400, format: "print" })).toMatchObject({
      status: "want",
      progressPct: 0,
      pageCountOverride: 400,
      format: "print",
      audioMinutes: null,
    });
    expect(await pages()).toEqual([]);

    expect((await state("paper", { page: 100 })).progressPct).toBe(25);
    expect((await log("paper", { page: 390 })).status).toBe(200);
    // Without their own count, the book's is the last page again; a place past it changes nothing.
    expect((await log("paper", { pageCountOverride: null, page: 390 })).status).toBe(422);
    expect((await state("paper", {})).pageCountOverride).toBe(400);
    expect(await state("paper", { pageCountOverride: null, page: 96 })).toMatchObject({
      pageCountOverride: null,
      progressPct: 25,
    });
    // Another reader's copy is their own.
    await shelve("paper", "reading", "lp_b");
    expect((await log("paper", { page: 400 }, "lp_b")).status).toBe(422);
  });

  it("finishes the book at its last page, as the Finished shelf does, and counts a second reading", async () => {
    await shelve("paper", "reading");
    await log("paper", { page: 300 });
    const done = await state("paper", { page: 384 });
    expect(done).toMatchObject({ status: "finished", progressPct: 100 });
    expect(done.finishedAt).toBeGreaterThan(0);
    const [trip] = await trips();
    expect(trip).toMatchObject({ progressPct: 100 });
    expect(trip.finishedAt).not.toBeNull();
    expect((await stats()).finishedThisYear).toBe(1);
    expect(await pages()).toEqual([84, 300]);

    // Said again, it is not finished twice.
    await log("paper", { page: 384 });
    expect(await trips()).toHaveLength(1);
    expect(await pages()).toEqual([84, 300]);
  });

  it("counts a book read again from its start, whatever the shelf last said", async () => {
    await shelve("paper", "reading");
    await log("paper", { page: 384 });
    // An hour on, so the new shelf is a second reading and not a slip of the menu.
    const then = new Date(Date.now() - 3_600_000);
    await db().update(schema.readThroughs).set({ startedAt: then, finishedAt: then });
    await shelve("paper", "reading");
    expect((await state("paper", { page: 10 })).status).toBe("reading");
    expect(await pages()).toEqual([10, 384]);
    expect(await trips()).toHaveLength(2);
  });

  it("refuses a signed-out caller, a book off the reader's shelf, another reader's book, and a book Foxing has the text for", async () => {
    expect((await log("paper", { page: 1 }, "")).status).toBe(401);
    // Not on this reader's shelf, whoever else has it there.
    await shelve("paper", "reading", "lp_b");
    expect((await log("paper", { page: 1 })).status).toBe(404);
    expect((await log("nothing", { page: 1 })).status).toBe(404);
    // Another reader's upload is not a book this reader can know of.
    const theirs = await uploadBook("lp_b", new Uint8Array(8));
    expect((await log(theirs.bookId, { percent: 10 })).status).toBe(404);

    // A classic is read in Foxing, which keeps the place itself.
    await seedBook("classic", { epubUrl: "books/classic.epub" });
    await shelve("classic", "reading");
    expect((await log("classic", { percent: 10 })).status).toBe(409);

    await shelve("paper", "reading");
    for (const body of [
      { page: 1, percent: 1 },
      { page: -1 },
      { page: 1.5 },
      { percent: 101 },
      { format: "vinyl" },
      { pageCountOverride: 0 },
      { audioMinutes: 20_001 },
    ])
      expect((await log("paper", body)).status).toBe(422);
    expect(await pages()).toEqual([]);
  });
});

it("counts a reader's own notes and highlights apart on their stats", async () => {
  const rows = [
    { userId: "lp_a", type: "note", body: "a" },
    { userId: "lp_a", type: "note", body: "b" },
    { userId: "lp_a", type: "highlight", selectedText: "c" },
    { userId: "lp_b", type: "note", body: "d" },
  ];
  await db().insert(schema.annotations).values(rows);
  expect((await stats()).streak).toMatchObject({ totalNotes: 2, totalHighlights: 1 });
});
