import type * as W from "@foxing/types";
import { schema, views } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  api,
  confirmAdult,
  freshReads,
  notes,
  patchRead,
  post,
  readPage,
  seatStatus,
  seedChapters,
  seedRead,
  setRead,
  setSeat,
} from "./reads-seed";
import { seedBook, DAY, db, seatOf } from "./test-api";

type Read = { read: W.ReadInfo };
type Chapters = { chapters: W.ReadChapterItem[] };

beforeEach(freshReads);

describe("a read's life", () => {
  it("starts as a draft nobody else sees, and publishes once it has a book and a chapter", async () => {
    const made = await post<Read>("/reads", "lead", { title: "Slow Emma", timezone: "UTC" });
    expect(made.status).toBe(201);
    const id = made.body.read.id;
    expect(made.body.read).toMatchObject({ state: "draft", title: "Slow Emma", seatsTaken: 1 });
    expect((await readPage(id, "ann")).status).toBe(404);
    expect((await post(`/reads/${id}/join`, "ann")).status).toBe(404);
    expect((await api<W.ReadsPage>("/reads")).body.reads).toHaveLength(0);

    expect((await post(`/reads/${id}/publish`, "lead")).status).toBe(422); // no book
    await patchRead(id, "lead", { bookId: "book" });
    expect((await post(`/reads/${id}/publish`, "lead")).status).toBe(422); // no chapters
    const scheduled = await api<Chapters>(`/reads/${id}/schedule`, {
      method: "PUT",
      user: "lead",
      body: { chapters: [{ chapterId: "book-1", opensAt: Date.now() + DAY }] },
    });
    expect(scheduled.body.chapters).toHaveLength(1);
    const leading = (await readPage(id, "lead")).body as W.ReadSeatPage;
    expect(leading.leading?.publishNeeds).toEqual([]);

    const published = await post<Read>(`/reads/${id}/publish`, "lead");
    expect(published.body.read.state).toBe("open");
    expect((await api<W.ReadsPage>("/reads")).body.reads.map((r) => r.id)).toEqual([id]);
    // The web's "Open to join" leaves a reader's own reads out in the query, so a page is never cut to nothing by them.
    expect((await views.listedReads(db(), {}, "lead")).reads).toEqual([]);
    expect((await views.listedReads(db(), {}, "ann")).reads.map((r) => r.id)).toEqual([id]);
    // Published: finished or canceled, never deleted, and its book is fixed.
    expect((await api(`/reads/${id}`, { method: "DELETE", user: "lead" })).status).toBe(409);
    await seedChapters("other", 1);
    expect((await patchRead(id, "lead", { bookId: "other" })).status).toBe(409);
  });

  it("an upload can never be a read's book, nor can someone else's release", async () => {
    await seedBook("up", { slug: "u_up", sourceType: "upload", addedBy: "ann" });
    await seedBook("rel", { slug: "r_rel", sourceType: "release", addedBy: "lead" });
    const body = { title: "Mine", timezone: "UTC" };
    expect((await post("/reads", "ann", { ...body, bookId: "up" })).status).toBe(404);
    expect((await post("/reads", "ann", { ...body, bookId: "rel" })).status).toBe(404);
    expect((await post("/reads", "lead", { ...body, bookId: "rel" })).status).toBe(201);
  });

  it("a draft can be deleted, by its leader only", async () => {
    const id = await seedRead("lead", "book", [1], {}, false);
    expect((await api(`/reads/${id}`, { method: "DELETE", user: "ann" })).status).toBe(404);
    expect((await api(`/reads/${id}`, { method: "DELETE", user: "lead" })).status).toBe(200);
    expect((await readPage(id, "lead")).status).toBe(404);
  });

  it("a read with a price cannot be published by a leader who cannot be paid", async () => {
    const price = { cents: 650, currency: "usd", kind: "monthly" };
    const id = await seedRead("lead", "book", [1], { price }, false);
    const leading = (await readPage(id, "lead")).body as W.ReadSeatPage;
    expect(leading.leading?.publishNeeds).toEqual(["payouts", "adult"]);
    expect((await post(`/reads/${id}/publish`, "lead")).body.code).toBe("adult_required");
    await confirmAdult("lead");
    expect((await post(`/reads/${id}/publish`, "lead")).body.code).toBe("payouts_required");
  });

  it("sets the schedule by pace or by date, in the book's order, and never moves an open chapter", async () => {
    const id = await seedRead("lead", "book", [-1, 1, 2], { startsOn: "2047-01-07" });
    const put = (body: unknown) =>
      api<{ chapters: W.ReadChapterItem[] }>(`/reads/${id}/schedule`, {
        method: "PUT",
        user: "lead",
        body,
      });
    const before = (await put({ chapterIds: ["book-1", "book-2", "book-3"] })).body.chapters;
    expect(before[0].isOpen).toBe(true);
    expect(before[0].opensAt).toBeLessThan(Date.now()); // the open chapter kept its own date
    // The unopened chapters are spaced from the start date: the open one took none of its days.
    expect(new Date(before[1].opensAt ?? 0).toISOString()).toBe("2047-01-07T06:00:00.000Z");
    expect(new Date(before[2].opensAt ?? 0).toISOString()).toBe("2047-01-08T06:00:00.000Z");

    expect((await put({ chapterIds: ["book-2", "book-3"] })).status).toBe(409); // the open one stays
    expect((await put({ chapterIds: ["book-1", "book-3", "book-2"] })).status).toBe(422);
    expect((await put({ chapterIds: ["book-1", "nope"] })).status).toBe(422);
    expect((await put({ chapterIds: ["book-1", "book-3"] })).body.chapters).toHaveLength(2);
    expect((await put({ chapterIds: ["book-1"] })).status).toBe(200);
    const byAnn = { method: "PUT", user: "ann", body: { chapterIds: ["book-1"] } };
    expect((await api(`/reads/${id}/schedule`, byAnn)).status).toBe(403);
  });

  it("an intro and a date are the leaders' to set; an open chapter keeps its date", async () => {
    const id = await seedRead("lead", "book", [-1, 1, 3]);
    const edit = (chapter: string, body: unknown, user = "lead") =>
      api<{ chapter: W.ReadChapterItem; intro: string | null }>(
        `/reads/${id}/chapters/${chapter}`,
        { method: "PATCH", user, body },
      );
    const set = await edit("book-2", { intro: "Watch Mr. Elton.", opensAt: Date.now() + 2 * DAY });
    expect(set.body.intro).toBe("Watch Mr. Elton.");
    expect(set.body.chapter.chapterId).toBe("book-2");
    expect((await edit("book-1", { opensAt: Date.now() + DAY })).status).toBe(409);
    expect((await edit("book-2", { opensAt: Date.now() + 9 * DAY })).status).toBe(422); // past the third
    expect((await edit("nope", { intro: "x" })).status).toBe(404);
    await post(`/reads/${id}/join`, "ann");
    expect((await edit("book-2", { intro: "mine" }, "ann")).status).toBe(403);
  });

  it("a pause moves every unopened chapter and no open one", async () => {
    const id = await seedRead("lead", "book", [-1, 1, null]);
    const { chapters: before } = (await readPage(id, "lead")).body as W.ReadSeatPage;
    const paused = await post<{ chapters: W.ReadChapterItem[] }>(`/reads/${id}/pause`, "lead", {
      days: 7,
    });
    const after = paused.body.chapters;
    expect(after[0].opensAt).toBe(before[0].opensAt);
    expect(after[1].opensAt).toBe((before[1].opensAt ?? 0) + 7 * DAY);
    expect(after[2].opensAt).toBeNull();
    // Over a change of the clocks a chapter keeps its time of day, and with nothing left to move nobody is told.
    const opensAt = (iso: string) =>
      db()
        .update(schema.readChapters)
        .set({ opensAt: new Date(iso) })
        .where(eq(schema.readChapters.chapterId, "book-2"));
    await setRead(id, { timezone: "America/Chicago" });
    await opensAt("2047-03-05T14:00:00Z");
    const moved = await post<Chapters>(`/reads/${id}/pause`, "lead", { days: 7 });
    expect(moved.body.chapters[1].opensAt).toBe(Date.parse("2047-03-12T13:00:00Z"));
    await setRead(id, { finishedAt: new Date() });
    expect((await post(`/reads/${id}/pause`, "lead", { days: 7 })).status).toBe(409);
  });

  it("dates by pace a chapter left without one, in the book's order even before chapters already open", async () => {
    const id = await seedRead("lead", "book", [null, -1, null], { startsOn: "2020-01-06" });
    await patchRead(id, "lead", { openTime: "09:30" });
    const { chapters } = (await readPage(id, "lead")).body as W.ReadSeatPage;
    expect(chapters.map((c) => c.isOpen)).toEqual([true, true, false]);
    expect(chapters[0].opensAt).toBe(chapters[1].opensAt);
  });

  it("by pace, a read that has started is spaced on from now, so nothing opens at once", async () => {
    const id = await seedRead("lead", "book", [-1, 30, 31], { startsOn: "2020-01-06" });
    const put = await api<Chapters>(`/reads/${id}/schedule`, {
      method: "PUT",
      user: "lead",
      body: { chapterIds: ["book-1", "book-2", "book-3"] },
    });
    const [first, second, third] = put.body.chapters;
    expect(first.isOpen).toBe(true);
    expect(second.isOpen).toBe(false);
    expect(second.opensAt).toBeGreaterThan(Date.now());
    expect(second.opensAt).toBeLessThanOrEqual(Date.now() + DAY);
    expect(third.opensAt).toBe((second.opensAt ?? 0) + DAY);
  });

  it("a new start day, time, pace or zone moves the unopened chapters and no open one", async () => {
    const id = await seedRead("lead", "book", [-1, 1, 2], { startsOn: "2047-01-07" });
    const dates = async () =>
      ((await readPage(id, "lead")).body as W.ReadSeatPage).chapters.map((c) =>
        new Date(c.opensAt ?? 0).toISOString(),
      );
    const [opened] = await dates();
    await patchRead(id, "lead", { openTime: "09:30" });
    expect(await dates()).toEqual([opened, "2047-01-07T09:30:00.000Z", "2047-01-08T09:30:00.000Z"]);
    await patchRead(id, "lead", { startsOn: "2047-02-01" });
    expect(await dates()).toEqual([opened, "2047-02-01T09:30:00.000Z", "2047-02-02T09:30:00.000Z"]);
    await patchRead(id, "lead", { pace: { chaptersPerOpening: 2, weekdays: [1] } });
    expect(await dates()).toEqual([opened, "2047-02-04T09:30:00.000Z", "2047-02-04T09:30:00.000Z"]);
    await patchRead(id, "lead", { timezone: "America/Chicago" });
    expect(await dates()).toEqual([opened, "2047-02-04T15:30:00.000Z", "2047-02-04T15:30:00.000Z"]);
    await patchRead(id, "lead", { title: "Renamed" }); // nothing the dates come from
    expect((await notes("lead")).length).toBe(0);
  });

  it("a pause, a new schedule, a new date and a moved start each tell every seat but the one who did it", async () => {
    const id = await seedRead("lead", "book", [-1, 1, 3], { startsOn: "2047-01-07" });
    await post(`/reads/${id}/join`, "ann");
    await setSeat(id, "bob", { status: "requested" });
    const changed = async (user: string) =>
      (await notes(user)).filter((n) => n.type === "read_changed").length;
    await post(`/reads/${id}/pause`, "lead", { days: 2 });
    expect(await changed("ann")).toBe(1);
    const body = { chapterIds: ["book-1", "book-2", "book-3"] };
    await api(`/reads/${id}/schedule`, { method: "PUT", user: "lead", body });
    expect(await changed("ann")).toBe(2);
    const chapter = `/reads/${id}/chapters/book-3`;
    await api(chapter, { method: "PATCH", user: "lead", body: { intro: "No date here." } });
    expect(await changed("ann")).toBe(2);
    const opensAt = Date.parse("2047-03-01T06:00:00Z");
    await api(chapter, { method: "PATCH", user: "lead", body: { opensAt } });
    expect(await changed("ann")).toBe(3);
    await patchRead(id, "lead", { startsOn: "2047-01-14" });
    expect(await changed("ann")).toBe(4);
    expect((await notes("ann"))[0]).toMatchObject({ data: { readId: id } });
    expect(await changed("lead")).toBe(0);
    expect(await changed("bob")).toBe(0); // no seat yet
  });

  it("a published free read takes a price only from a leader who could publish one", async () => {
    const price = { cents: 650, currency: "usd", kind: "once" };
    const id = await seedRead("lead", "book", [1]);
    expect((await patchRead(id, "lead", { price })).body.code).toBe("adult_required");
    await confirmAdult("lead");
    const refused = await patchRead(id, "lead", { price, title: "Now paid" });
    expect(refused.body.code).toBe("payouts_required");
    const { read } = (await readPage(id, "lead")).body as W.ReadSeatPage;
    expect(read).toMatchObject({ price: null, title: "Read of book" }); // nothing of the change was kept
    const draft = await seedRead("lead", "book", [1], {}, false);
    expect((await patchRead(draft, "lead", { price })).status).toBe(200); // publishing checks a draft
  });

  it("finishing closes the door unless the read is self-paced; its seats stay", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await post(`/reads/${id}/join`, "ann");
    expect((await post(`/reads/${id}/finish`, "ann")).status).toBe(403);
    const finished = await post<Read>(`/reads/${id}/finish`, "lead");
    expect(finished.body.read).toMatchObject({ state: "finished", canJoin: false });
    expect((await post(`/reads/${id}/join`, "bob")).status).toBe(409);
    expect((await readPage(id, "ann")).body.view).toBe("seat");
    // A published read keeps the way it opens.
    expect((await patchRead(id, "lead", { selfPaced: true })).status).toBe(409);
    await setRead(id, { selfPaced: true });
    expect((await post(`/reads/${id}/join`, "bob")).status).toBe(201);
  });

  it("canceling takes the dates off unopened chapters, keeps free seats and takes no one new", async () => {
    const id = await seedRead("lead", "book", [-1, 1]);
    await post(`/reads/${id}/join`, "ann");
    const canceled = await post<Read & { refunds: number }>(`/reads/${id}/cancel`, "lead");
    expect(canceled.body).toMatchObject({ refunds: 0, read: { state: "cancelled" } }); // codespell:ignore
    const seen = (await readPage(id, "ann")).body as W.ReadSeatPage;
    expect(seen.chapters.map((c) => [c.isOpen, c.opensAt === null])).toEqual([
      [true, false],
      [false, true],
    ]);
    expect((await post(`/reads/${id}/join`, "bob")).status).toBe(409);
    expect((await api<W.ReadsPage>("/reads")).body.reads).toHaveLength(0);
    // Asked again, it only makes any refund Stripe could not make the first time.
    expect((await post(`/reads/${id}/cancel`, "lead")).status).toBe(200);
  });

  it("canceling tells every seat once, and ends at once everyone still waiting for one", async () => {
    const id = await seedRead("lead", "book", [-1, 1]);
    await post(`/reads/${id}/join`, "ann");
    await setSeat(id, "bob", { status: "requested" });
    await setSeat(id, "cy", { status: "invited" });
    await post(`/reads/${id}/cancel`, "lead");
    expect(await seatStatus(id, "ann")).toBe("active"); // free: keeps what had opened
    expect(await seatStatus(id, "bob")).toBe("ended");
    expect(await seatStatus(id, "cy")).toBe("ended");
    expect(await seatStatus(id, "lead")).toBe("active");
    const told = (await notes("ann")).filter((n) => n.type === "read_cancelled"); // codespell:ignore
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ title: "Read of book was canceled", body: null });
    expect(await notes("lead")).toHaveLength(0);
    expect(await notes("bob")).toHaveLength(0);
  });

  it("canceling a read with a price ends every seat but the leader's at once", async () => {
    const id = await seedRead("lead", "book", [-1, 1]);
    await setRead(id, { priceCents: 650, currency: "usd", priceKind: "once" });
    await setSeat(id, "ann", { status: "active", role: "moderator", shareEmail: true });
    await setSeat(id, "bob", { status: "past_due" });
    await setSeat(id, "cy", { status: "pending_payment", payBy: new Date(Date.now() + DAY) });
    await setSeat(id, "co", { status: "banned" });
    await post(`/reads/${id}/cancel`, "lead");
    expect(await seatOf(id, "ann")).toMatchObject({
      status: "ended",
      role: "member",
      shareEmail: false,
    });
    expect(await seatStatus(id, "bob")).toBe("ended");
    expect(await seatOf(id, "cy")).toMatchObject({ status: "ended", payBy: null });
    expect(await seatStatus(id, "co")).toBe("banned"); // a removed reader is not let back in by "ended"
    expect(await seatStatus(id, "lead")).toBe("active");
    expect((await readPage(id, "ann")).body.view).toBe("public");
    expect((await notes("ann")).map((n) => n.type)).toEqual(["read_cancelled"]); // codespell:ignore
  });

  it("lists reads by search, state, book, and price", async () => {
    const a = await seedRead("lead", "book", [-1], { title: "Emma, slowly" });
    const b = await seedRead("lead", "book", [5], { title: "Persuasion" });
    await seedRead("lead", "book", [1], { title: "Hidden", visibility: "private" });
    await setRead(b, { priceCents: 650, currency: "usd", priceKind: "monthly" });
    const list = async (query: string) =>
      (await api<W.ReadsPage>(`/reads${query}`)).body.reads.map((r) => r.id);
    expect((await list("")).sort()).toEqual([a, b].sort());
    expect(await list("?q=emma")).toEqual([a]);
    expect(await list("?freeOnly=true")).toEqual([a]);
    expect(await list("?state=open")).toEqual([b]);
    expect(await list("?state=running")).toEqual([a]);
    expect(await list("?bookId=nope")).toEqual([]);
    expect((await list("?bookId=book")).sort()).toEqual([a, b].sort());
    const priced = (await api<W.ReadsPage>("/reads?q=persuasion")).body.reads[0];
    expect(priced.price).toEqual({ cents: 650, currency: "usd", kind: "monthly" });
  });

  it("Discover gets the reads still to start, the soonest first, however new the rest are", async () => {
    const later = await seedRead("lead", "book", [9]);
    const soon = await seedRead("lead", "book", [2, 3]);
    await seedRead("lead", "book", [20]);
    await seedRead("lead", "book", [-1, 1]);
    await seedRead("lead", "book", [1], { visibility: "private" });
    expect((await views.startingReads(db(), 2)).map((r) => r.id)).toEqual([soon, later]);
  });

  it("the discover and book pages show the public reads, and no draft or private one", async () => {
    const open = await seedRead("lead", "book", [5]);
    await seedRead("lead", "book", [5], { visibility: "private" });
    await seedRead("lead", "book", [5], {}, false);
    const ids = (page: { reads: W.ReadCard[] }) => page.reads.map((r) => r.id);
    expect(ids((await api<W.DiscoverPage>("/discover")).body)).toEqual([open]);
    expect(ids((await api<W.BookPage>("/books/book")).body)).toEqual([open]);
  });
});
