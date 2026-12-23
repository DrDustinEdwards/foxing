import type * as W from "@foxing/types";
import { schema } from "@foxing/core";
import { and, desc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  api,
  DAY,
  db,
  post,
  seatOf,
  seedChapters,
  seedRead,
  setRead,
  setSeat,
  wipe,
} from "./reads-seed";
import { seedBook, seedUser } from "./test-api";

type Read = { read: W.ReadInfo };
type Chapters = { chapters: W.ReadChapterItem[] };
const status = async (readId: string, userId: string) => (await seatOf(readId, userId))?.status;
const page = (readId: string, user?: string, code?: string) =>
  api<W.ReadPage>(`/reads/${readId}${code ? `?code=${code}` : ""}`, { user });
const patch = (path: string, user: string, body: unknown) =>
  api<Read>(path, { method: "PATCH", user, body });
const leave = (readId: string, user: string) =>
  api(`/reads/${readId}/seats/me`, { method: "DELETE", user });

const notes = (userId: string) =>
  db()
    .select()
    .from(schema.notifications)
    .where(eq(schema.notifications.userId, userId))
    .orderBy(desc(schema.notifications.createdAt), desc(schema.notifications.id));

const confirmAdult = (userId: string) =>
  db()
    .update(schema.profiles)
    .set({ adultConfirmedAt: new Date() })
    .where(eq(schema.profiles.id, userId));

beforeEach(async () => {
  await wipe();
  for (const id of ["lead", "co", "ann", "bob", "cy"]) await seedUser(id);
  await seedChapters("book", 3);
});

describe("a read's life", () => {
  it("starts as a draft nobody else sees, and publishes once it has a book and a chapter", async () => {
    const made = await post<Read>("/reads", "lead", { title: "Slow Emma", timezone: "UTC" });
    expect(made.status).toBe(201);
    const id = made.body.read.id;
    expect(made.body.read).toMatchObject({ state: "draft", title: "Slow Emma", seatsTaken: 1 });
    expect((await page(id, "ann")).status).toBe(404);
    expect((await post(`/reads/${id}/join`, "ann")).status).toBe(404);
    expect((await api<W.ReadsPage>("/reads")).body.reads).toHaveLength(0);

    expect((await post(`/reads/${id}/publish`, "lead")).status).toBe(422); // no book
    await patch(`/reads/${id}`, "lead", { bookId: "book" });
    expect((await post(`/reads/${id}/publish`, "lead")).status).toBe(422); // no chapters
    const scheduled = await api<Chapters>(`/reads/${id}/schedule`, {
      method: "PUT",
      user: "lead",
      body: { chapters: [{ chapterId: "book-1", opensAt: Date.now() + DAY }] },
    });
    expect(scheduled.body.chapters).toHaveLength(1);
    const leading = (await page(id, "lead")).body as W.ReadSeatPage;
    expect(leading.leading?.publishNeeds).toEqual([]);

    const published = await post<Read>(`/reads/${id}/publish`, "lead");
    expect(published.body.read.state).toBe("open");
    expect((await api<W.ReadsPage>("/reads")).body.reads.map((r) => r.id)).toEqual([id]);
    // Published: finished or canceled, never deleted, and its book is fixed.
    expect((await api(`/reads/${id}`, { method: "DELETE", user: "lead" })).status).toBe(409);
    await seedChapters("other", 1);
    expect((await patch(`/reads/${id}`, "lead", { bookId: "other" })).status).toBe(409);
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
    expect((await page(id, "lead")).status).toBe(404);
  });

  it("a read with a price cannot be published by a leader who cannot be paid", async () => {
    const price = { cents: 650, currency: "usd", kind: "monthly" };
    const id = await seedRead("lead", "book", [1], { price }, false);
    const leading = (await page(id, "lead")).body as W.ReadSeatPage;
    expect(leading.leading?.publishNeeds).toEqual(["payouts", "adult"]);
    expect((await post(`/reads/${id}/publish`, "lead")).body.code).toBe("adult_required");
    await confirmAdult("lead");
    expect((await post(`/reads/${id}/publish`, "lead")).body.code).toBe("payouts_required");
  });

  it("sets the schedule by pace or by date, in the book's order, and never moves an open chapter", async () => {
    const id = await seedRead("lead", "book", [-1, 1, 2], { startsOn: "2030-01-07" });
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
    expect(new Date(before[1].opensAt ?? 0).toISOString()).toBe("2030-01-07T06:00:00.000Z");
    expect(new Date(before[2].opensAt ?? 0).toISOString()).toBe("2030-01-08T06:00:00.000Z");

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
    const { chapters: before } = (await page(id, "lead")).body as W.ReadSeatPage;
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
    await opensAt("2030-03-05T14:00:00Z");
    const moved = await post<Chapters>(`/reads/${id}/pause`, "lead", { days: 7 });
    expect(moved.body.chapters[1].opensAt).toBe(Date.parse("2030-03-12T13:00:00Z"));
    await setRead(id, { finishedAt: new Date() });
    expect((await post(`/reads/${id}/pause`, "lead", { days: 7 })).status).toBe(409);
  });

  it("dates by pace a chapter left without one, in the book's order even before chapters already open", async () => {
    const id = await seedRead("lead", "book", [null, -1, null], { startsOn: "2020-01-06" });
    await patch(`/reads/${id}`, "lead", { openTime: "09:30" });
    const { chapters } = (await page(id, "lead")).body as W.ReadSeatPage;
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
    const id = await seedRead("lead", "book", [-1, 1, 2], { startsOn: "2030-01-07" });
    const dates = async () =>
      ((await page(id, "lead")).body as W.ReadSeatPage).chapters.map((c) =>
        new Date(c.opensAt ?? 0).toISOString(),
      );
    const [opened] = await dates();
    await patch(`/reads/${id}`, "lead", { openTime: "09:30" });
    expect(await dates()).toEqual([opened, "2030-01-07T09:30:00.000Z", "2030-01-08T09:30:00.000Z"]);
    await patch(`/reads/${id}`, "lead", { startsOn: "2030-02-01" });
    expect(await dates()).toEqual([opened, "2030-02-01T09:30:00.000Z", "2030-02-02T09:30:00.000Z"]);
    await patch(`/reads/${id}`, "lead", { pace: { chaptersPerOpening: 2, weekdays: [1] } });
    expect(await dates()).toEqual([opened, "2030-02-04T09:30:00.000Z", "2030-02-04T09:30:00.000Z"]);
    await patch(`/reads/${id}`, "lead", { timezone: "America/Chicago" });
    expect(await dates()).toEqual([opened, "2030-02-04T15:30:00.000Z", "2030-02-04T15:30:00.000Z"]);
    await patch(`/reads/${id}`, "lead", { title: "Renamed" }); // nothing the dates come from
    expect((await notes("lead")).length).toBe(0);
  });

  it("a pause, a new schedule, a new date and a moved start each tell every seat but the one who did it", async () => {
    const id = await seedRead("lead", "book", [-1, 1, 3], { startsOn: "2030-01-07" });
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
    const opensAt = Date.parse("2030-03-01T06:00:00Z");
    await api(chapter, { method: "PATCH", user: "lead", body: { opensAt } });
    expect(await changed("ann")).toBe(3);
    await patch(`/reads/${id}`, "lead", { startsOn: "2030-01-14" });
    expect(await changed("ann")).toBe(4);
    expect((await notes("ann"))[0]).toMatchObject({ data: { readId: id } });
    expect(await changed("lead")).toBe(0);
    expect(await changed("bob")).toBe(0); // no seat yet
  });

  it("a published free read takes a price only from a leader who could publish one", async () => {
    const price = { cents: 650, currency: "usd", kind: "once" };
    const id = await seedRead("lead", "book", [1]);
    expect((await patch(`/reads/${id}`, "lead", { price })).body.code).toBe("adult_required");
    await confirmAdult("lead");
    const refused = await patch(`/reads/${id}`, "lead", { price, title: "Now paid" });
    expect(refused.body.code).toBe("payouts_required");
    const { read } = (await page(id, "lead")).body as W.ReadSeatPage;
    expect(read).toMatchObject({ price: null, title: "Read of book" }); // nothing of the change was kept
    const draft = await seedRead("lead", "book", [1], {}, false);
    expect((await patch(`/reads/${draft}`, "lead", { price })).status).toBe(200); // publishing checks a draft
  });

  it("finishing closes the door unless the read is self-paced; its seats stay", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await post(`/reads/${id}/join`, "ann");
    expect((await post(`/reads/${id}/finish`, "ann")).status).toBe(403);
    const finished = await post<Read>(`/reads/${id}/finish`, "lead");
    expect(finished.body.read).toMatchObject({ state: "finished", canJoin: false });
    expect((await post(`/reads/${id}/join`, "bob")).status).toBe(409);
    expect((await page(id, "ann")).body.view).toBe("seat");
    // A published read keeps the way it opens.
    expect((await patch(`/reads/${id}`, "lead", { selfPaced: true })).status).toBe(409);
    await setRead(id, { selfPaced: true });
    expect((await post(`/reads/${id}/join`, "bob")).status).toBe(201);
  });

  it("canceling takes the dates off unopened chapters, keeps free seats and takes no one new", async () => {
    const id = await seedRead("lead", "book", [-1, 1]);
    await post(`/reads/${id}/join`, "ann");
    const canceled = await post<Read & { refunds: number }>(`/reads/${id}/cancel`, "lead");
    expect(canceled.body).toMatchObject({ refunds: 0, read: { state: "cancelled" } }); // codespell:ignore
    const seen = (await page(id, "ann")).body as W.ReadSeatPage;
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
    expect(await status(id, "ann")).toBe("active"); // free: keeps what had opened
    expect(await status(id, "bob")).toBe("ended");
    expect(await status(id, "cy")).toBe("ended");
    expect(await status(id, "lead")).toBe("active");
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
    expect(await status(id, "bob")).toBe("ended");
    expect(await seatOf(id, "cy")).toMatchObject({ status: "ended", payBy: null });
    expect(await status(id, "co")).toBe("banned"); // a removed reader is not let back in by "ended"
    expect(await status(id, "lead")).toBe("active");
    expect((await page(id, "ann")).body.view).toBe("public");
    expect((await notes("ann")).map((n) => n.type)).toEqual(["read_cancelled"]); // codespell:ignore
  });

  it("lists reads by search, book and price, a page at a time", async () => {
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
    const priced = (await api<W.ReadsPage>("/reads?q=persuasion")).body.reads[0];
    expect(priced.price).toEqual({ cents: 650, currency: "usd", kind: "monthly" });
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

describe("what a read shows", () => {
  it("without a seat: the card, chapter titles and dates, and nothing of its talk or people", async () => {
    const id = await seedRead("lead", "book", [-1, 1]);
    await db().insert(schema.clubThreads).values({ clubId: id, authorId: "lead", title: "Hello" });
    for (const viewer of [undefined, "ann"]) {
      const { body } = await page(id, viewer);
      expect(body.view).toBe("public");
      expect(Object.keys(body).sort()).toEqual(
        ["buys", "chapters", "isClub", "memberApproval", "read", "seat", "view"].sort(),
      );
      expect(JSON.stringify(body)).not.toContain("Hello");
    }
    expect((await api(`/reads/${id}/people`, { user: "ann" })).body.code).toBe("seat_required");
    expect((await api(`/reads/${id}/people`)).status).toBe(401);
  });

  it("with a seat: chapters with the gate's answers, talk, and the leaders' part for leaders only", async () => {
    const id = await seedRead("lead", "book", [-1, 1]);
    await post(`/reads/${id}/join`, "ann");
    const seen = (await page(id, "ann")).body as W.ReadSeatPage;
    expect(seen.view).toBe("seat");
    expect(seen.leading).toBeNull();
    expect(seen.seat).toMatchObject({ role: "member", status: "active", shareEmail: false });
    // A classic's text is public; the schedule holds back the guidance and the talk.
    expect(seen.chapters.map((c) => c.gate)).toEqual([
      { text: true, guidance: true, group: false, write: true },
      { text: true, guidance: false, group: false, write: false },
    ]);
    const led = (await page(id, "lead")).body as W.ReadSeatPage;
    expect(led.leading).toMatchObject({ waiting: 0, openReports: 0 });
    expect(led.leading?.joinCode).toMatch(/^[A-Z0-9]{10}$/);
    expect(led.chapters[1].gate).toEqual({ text: true, guidance: true, group: true, write: true });
  });

  it("finishing or revealing a chapter opens the group's talk for it, and counts for the leaders", async () => {
    const id = await seedRead("lead", "book", [-1, -1]);
    await post(`/reads/${id}/join`, "ann");
    await db()
      .insert(schema.readThroughs)
      .values({ id: "trip", userId: "ann", bookId: "book", startedAt: new Date() });
    const record = { readThroughId: "trip", userId: "ann", bookId: "book", source: "done" };
    await db()
      .insert(schema.readerChapters)
      .values([
        { ...record, chapterId: "book-1", finishedAt: new Date() },
        { ...record, chapterId: "book-2", revealedAt: new Date() },
      ]);
    const seen = (await page(id, "ann")).body as W.ReadSeatPage;
    expect(seen.chapters.map((c) => c.gate.group)).toEqual([true, true]);
    expect(seen.streak).toBe(1);
    const led = (await page(id, "lead")).body as W.ReadSeatPage;
    expect(led.leading?.chapters.map((c) => c.finishedCount)).toEqual([1, 0]); // revealed is not finished
  });

  it("a link-only read is not found without its code, and joined by code or invitation only", async () => {
    const id = await seedRead("lead", "book", [-1], { visibility: "private" });
    const code = ((await page(id, "lead")).body as W.ReadSeatPage).leading?.joinCode ?? "";
    expect((await page(id, "ann")).status).toBe(404);
    expect((await page(id)).status).toBe(404);
    expect((await page(id, "ann", "WRONG")).status).toBe(404);
    expect((await page(id, undefined, code)).body.view).toBe("public");
    expect((await post(`/reads/${id}/join`, "ann")).status).toBe(404);
    expect((await api<W.ReadsPage>("/reads")).body.reads).toHaveLength(0);

    const preview = await api<W.JoinPreview>(`/join/${code}`);
    expect(preview.body.read).toMatchObject({ id, seatsTaken: 1, canJoin: true });
    expect(preview.body.chapters).toEqual([
      { chapterId: "book-1", title: "Chapter 1", opensAt: expect.any(Number) },
    ]);
    const joined = await post<W.JoinResult>(`/join/${code}`, "ann");
    expect(joined.status).toBe(201);
    expect(joined.body).toMatchObject({ read: { id }, seat: { status: "active", readId: id } });
    expect((await api(`/join/NOPE`)).status).toBe(404);

    // A new code ends the old link; only the leader makes one.
    await post(`/reads/${id}/seats/ann/role`, "lead", { role: "moderator" });
    expect((await post(`/reads/${id}/invite-code`, "ann")).status).toBe(403);
    const rotated = await post<{ joinCode: string }>(`/reads/${id}/invite-code`, "lead");
    expect(rotated.body.joinCode).not.toBe(code);
    expect((await post(`/join/${code}`, "bob")).status).toBe(404);
  });

  it("/reads/mine holds every seat that is not over, with its status", async () => {
    const id = await seedRead("lead", "book", [-1], { memberApproval: true });
    await post(`/reads/${id}/join`, "ann");
    const mine = async (user: string) =>
      (await api<{ reads: W.MyReadCard[] }>("/reads/mine", { user })).body.reads.map((r) => r.seat);
    expect(await mine("ann")).toEqual([{ role: "member", status: "requested" }]);
    expect(await mine("lead")).toEqual([{ role: "owner", status: "active" }]);
    await leave(id, "ann");
    expect(await mine("ann")).toEqual([]);
  });
});

describe("seat moves", () => {
  it("free: joins to active, and again changes nothing; leaves to left; joins again", async () => {
    const id = await seedRead("lead", "book", [-1]);
    const joined = await post<W.JoinResult>(`/reads/${id}/join`, "ann", { ownCopy: true });
    expect(joined.status).toBe(201);
    expect(joined.body.seat).toMatchObject({ status: "active", ownCopy: true, payBy: null });
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe("active");
    expect((await leave(id, "ann")).status).toBe(200);
    expect(await status(id, "ann")).toBe("left");
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe("active");
    expect((await leave(id, "lead")).status).toBe(409); // the leader hands over or ends it
    expect((await leave(id, "cy")).status).toBe(404);
  });

  it("approval on: requested, then approved to active or declined to left; only the leaders decide", async () => {
    const id = await seedRead("lead", "book", [-1], { memberApproval: true });
    for (const who of ["ann", "bob"]) {
      expect((await post<W.JoinResult>(`/reads/${id}/join`, who)).body.seat.status).toBe(
        "requested",
      );
    }
    expect((await post(`/reads/${id}/seats/ann/approve`, "bob")).status).toBe(403);
    const approved = await post<{ person: W.ReadPerson }>(`/reads/${id}/seats/ann/approve`, "lead");
    expect(approved.body.person).toMatchObject({ userId: "ann", leading: { status: "active" } });
    expect((await post(`/reads/${id}/seats/ann/approve`, "lead")).status).toBe(409);
    expect((await post(`/reads/${id}/seats/bob/decline`, "lead")).status).toBe(200);
    expect(await status(id, "bob")).toBe("left");
    expect((await post(`/reads/${id}/seats/bob/decline`, "lead")).status).toBe(409);
    // Declined is left: asking again works as from none.
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "bob")).body.seat.status).toBe(
      "requested",
    );
    const [told] = await db()
      .select()
      .from(schema.notifications)
      .where(
        and(eq(schema.notifications.userId, "ann"), eq(schema.notifications.type, "club_approval")),
      );
    expect(told.data).toMatchObject({ clubId: id });
  });

  it("full: waitlisted, and approved only when a seat frees", async () => {
    const id = await seedRead("lead", "book", [-1], { seatLimit: 2 });
    await post(`/reads/${id}/join`, "ann");
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "bob")).body.seat.status).toBe(
      "waitlisted",
    );
    expect((await post(`/reads/${id}/seats/bob/approve`, "lead")).body.code).toBe("read_full");
    await leave(id, "ann");
    expect((await post(`/reads/${id}/seats/bob/approve`, "lead")).status).toBe(200);
    expect(await status(id, "bob")).toBe("active");
  });

  it("paid: joining or approval never makes a seat active; it waits unpaid, held by a deadline", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await setRead(id, { priceCents: 650, currency: "usd", priceKind: "monthly" });
    const joined = await post<W.JoinResult>(`/reads/${id}/join`, "ann");
    expect(joined.body.seat.status).toBe("pending_payment");
    const hold = (joined.body.seat.payBy ?? 0) - Date.now();
    expect(hold).toBeGreaterThan(34 * 60_000);
    expect(hold).toBeLessThanOrEqual(35 * 60_000);
    expect((await page(id, "ann")).body.view).toBe("public"); // no talk before paying
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe(
      "pending_payment",
    );

    await setRead(id, { memberApproval: true });
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "bob")).body.seat.status).toBe(
      "requested",
    );
    await post(`/reads/${id}/seats/bob/approve`, "lead");
    const approved = await seatOf(id, "bob");
    expect(approved?.status).toBe("pending_payment");
    const toPay = (approved?.payBy?.getTime() ?? 0) - Date.now();
    expect(toPay).toBeGreaterThan(71 * 3_600_000);
    expect(toPay).toBeLessThanOrEqual(72 * 3_600_000);

    // Paid for (PAY's order events write these): a past-due seat keeps its place; an ended one may pay again.
    await setSeat(id, "ann", { status: "past_due" });
    expect((await page(id, "ann")).body.view).toBe("seat");
    await setSeat(id, "ann", { status: "ended" });
    expect((await page(id, "ann")).body.view).toBe("public");
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe(
      "requested",
    );
  });

  it("for adults: marked only by a leader of 18 or over, and joined only with the same confirm", async () => {
    const id = await seedRead("lead", "book", [1]);
    expect((await patch(`/reads/${id}`, "lead", { adultsOnly: true })).body.code).toBe(
      "adult_required",
    );
    await confirmAdult("lead");
    expect((await patch(`/reads/${id}`, "lead", { adultsOnly: true })).status).toBe(200);
    // Anyone can see the mark before they join.
    const shown = (await page(id, "ann")).body as W.ReadPublicPage;
    expect(shown.read.adultsOnly).toBe(true);
    const refused = await post(`/reads/${id}/join`, "ann");
    expect([refused.status, refused.body.code]).toEqual([403, "adult_required"]);
    expect(await status(id, "ann")).toBeUndefined();
    await confirmAdult("ann");
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe("active");
  });

  it("a class: readers join free until the seats its payer bought are used", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await setRead(id, { priceCents: 1000, currency: "usd", priceKind: "group", seatsPaid: 1 });
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe("active");
    expect((await post(`/reads/${id}/join`, "bob")).body.code).toBe("read_full");
    expect(((await page(id)).body as W.ReadPublicPage).read.price).toBeNull();
  });

  it("removed: banned, never back by leaving or joining; the ban lifts to left, not to a seat", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await post(`/reads/${id}/join`, "ann");
    const banned = await post<{ person: W.ReadPerson }>(`/reads/${id}/seats/ann/ban`, "lead", {
      reason: "spoilers",
    });
    expect(banned.body.person.leading).toMatchObject({ status: "banned", banReason: "spoilers" });
    expect((await page(id, "ann")).body.view).toBe("public");
    expect((await leave(id, "ann")).status).toBe(403);
    expect((await post(`/reads/${id}/join`, "ann")).status).toBe(403);
    expect(await status(id, "ann")).toBe("banned");

    expect((await post(`/reads/${id}/seats/bob/unban`, "lead")).status).toBe(409);
    const lifted = await post<{ person: W.ReadPerson }>(`/reads/${id}/seats/ann/unban`, "lead");
    expect(lifted.body.person.leading).toMatchObject({ status: "left", bannedAt: null });
    expect((await page(id, "ann")).body.view).toBe("public");
    expect((await post<W.JoinResult>(`/reads/${id}/join`, "ann")).body.seat.status).toBe("active");
  });

  it("roles: the leader names co-leaders; a co-leader acts on readers, never on a leader", async () => {
    const id = await seedRead("lead", "book", [-1]);
    for (const who of ["co", "ann", "bob"]) await post(`/reads/${id}/join`, who);
    const role = (target: string, by: string, to: string) =>
      post<{ person: W.ReadPerson }>(`/reads/${id}/seats/${target}/role`, by, { role: to });
    expect((await role("co", "lead", "moderator")).body.person.role).toBe("moderator");
    expect((await role("ann", "co", "moderator")).status).toBe(403);
    expect((await role("lead", "lead", "member")).status).toBe(403);
    expect((await role("co", "lead", "owner")).status).toBe(422); // leadership moves by hand-over
    expect((await role("cy", "lead", "moderator")).status).toBe(404);

    const mute = (target: string, by: string, minutes = 60) =>
      post<{ person: W.ReadPerson }>(`/reads/${id}/seats/${target}/mute`, by, { minutes });
    expect((await mute("ann", "co")).body.person.leading?.mutedUntil).toBeGreaterThan(Date.now());
    expect(((await page(id, "ann")).body as W.ReadSeatPage).chapters[0].gate.write).toBe(false);
    expect((await mute("ann", "co", 0)).body.person.leading?.mutedUntil).toBeNull();
    expect((await mute("lead", "co")).status).toBe(403);
    expect((await mute("ann", "bob")).status).toBe(403);
    await role("bob", "lead", "moderator");
    expect((await post(`/reads/${id}/seats/bob/ban`, "co")).status).toBe(403); // not on each other
    expect((await post(`/reads/${id}/seats/bob/ban`, "lead")).status).toBe(200);
    expect((await seatOf(id, "bob"))?.role).toBe("member"); // a removed co-leader leads nothing

    // A co-leader edits the about text and the schedule, and nothing else of the read.
    expect((await patch(`/reads/${id}`, "co", { about: "New words." })).body.read.about).toBe(
      "New words.",
    );
    expect((await patch(`/reads/${id}`, "co", { title: "Mine now" })).status).toBe(403);
    expect((await patch(`/reads/${id}`, "ann", { about: "x" })).status).toBe(403);
    for (const move of ["publish", "finish", "cancel", "next"]) {
      expect((await post(`/reads/${id}/${move}`, "co", { title: "x" })).status).toBe(403);
    }
    expect((await post(`/reads/${id}/pause`, "co", { days: 1 })).status).toBe(200);
  });

  it("the people list: seats for a reader, every status and progress for the leaders, no one blocked", async () => {
    const id = await seedRead("lead", "book", [-1], { memberApproval: true });
    for (const who of ["ann", "bob", "cy"]) await post(`/reads/${id}/join`, who);
    for (const who of ["ann", "bob"]) await post(`/reads/${id}/seats/${who}/approve`, "lead");
    const people = async (user: string, query = "") =>
      (await api<W.ReadPeoplePage>(`/reads/${id}/people${query}`, { user })).body.people;
    const seen = await people("ann");
    expect(seen.map((p) => p.userId).sort()).toEqual(["ann", "bob", "lead"]);
    expect(seen.every((p) => p.leading === undefined)).toBe(true);
    expect((await people("ann", "?status=requested")).map((p) => p.userId).sort()).toEqual([
      "ann",
      "bob",
      "lead",
    ]);
    const waiting = await people("lead", "?status=requested");
    expect(waiting.map((p) => [p.userId, p.leading?.status])).toEqual([["cy", "requested"]]);
    expect(await people("lead")).toHaveLength(4);
    await db().insert(schema.blocks).values({ blockerId: "ann", blockedId: "bob" });
    expect((await people("ann")).map((p) => p.userId).sort()).toEqual(["ann", "lead"]);
    expect(await people("lead")).toHaveLength(4); // a leader still sees a blocked reader
  });

  it("an email goes to the leader alone, for a current seat whose reader ticked the box at 18 or over", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await post(`/reads/${id}/join`, "co");
    await post(`/reads/${id}/seats/co/role`, "lead", { role: "moderator" });
    expect((await post(`/reads/${id}/join`, "ann", { shareEmail: true })).body.code).toBe(
      "adult_required",
    );
    expect(await seatOf(id, "ann")).toBeNull();
    await confirmAdult("ann");
    await post(`/reads/${id}/join`, "ann", { shareEmail: true });
    await post(`/reads/${id}/join`, "bob");
    const emails = () => api<W.ReadEmails>(`/reads/${id}/emails`, { user: "lead" });
    expect((await emails()).body.emails).toEqual([
      {
        userId: "ann",
        name: "ann",
        email: "ann@example.com",
        sharedAt: expect.any(Number),
        joinedAt: expect.any(Number),
      },
    ]);
    expect((await api(`/reads/${id}/emails`, { user: "co" })).status).toBe(403);
    expect((await api(`/reads/${id}/emails`, { user: "bob" })).status).toBe(403);
    expect((await api(`/reads/${id}/emails`, { user: "cy" })).status).toBe(404);

    const csv = await post(`/reads/${id}/emails/export`, "lead");
    expect(csv.text).toContain("ann@example.com");
    expect(csv.text).not.toContain("bob@example.com");
    // Each look and each file is written down: whose addresses were seen is a record, not a guess.
    const seen = await db().select().from(schema.adminAuditLog);
    expect(seen.map((r) => `${r.actor} ${r.action}`).sort()).toEqual([
      "lead read.emails.export",
      "lead read.emails.read",
    ]);
    expect((await post(`/reads/${id}/emails/export`, "co")).status).toBe(403);

    // The reader unticks it, or leaves: the address is gone from the leader's list at once.
    const seat = await api<{ seat: W.MySeat }>(`/reads/${id}/seats/me`, {
      method: "PATCH",
      user: "ann",
      body: { shareEmail: false },
    });
    expect(seat.body.seat).toMatchObject({ shareEmail: false, shareEmailAt: null });
    expect((await emails()).body.emails).toEqual([]);
    await api(`/reads/${id}/seats/me`, {
      method: "PATCH",
      user: "ann",
      body: { shareEmail: true },
    });
    await leave(id, "ann");
    expect((await emails()).body.emails).toEqual([]);
    expect((await seatOf(id, "ann"))?.shareEmail).toBe(false);
  });
});

describe("the leader changes", () => {
  it("hands the read over whole: the new leader leads, the old one stays as a co-leader, chapter threads follow", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await post(`/reads/${id}/join`, "ann");
    await db()
      .insert(schema.clubThreads)
      .values([
        { id: "t-chapter", clubId: id, authorId: "lead", title: "Chapter 1", chapterId: "book-1" },
        { id: "t-general", clubId: id, authorId: "lead", title: "Hello" },
      ]);
    expect((await post(`/reads/${id}/hand-over`, "lead", { userId: "cy" })).status).toBe(422);
    expect((await post(`/reads/${id}/hand-over`, "lead", { userId: "lead" })).status).toBe(422);
    expect((await post(`/reads/${id}/hand-over`, "ann", { userId: "ann" })).status).toBe(403);
    const handed = await post<Read>(`/reads/${id}/hand-over`, "lead", { userId: "ann" });
    expect(handed.body.read.leader?.id).toBe("ann");
    expect((await seatOf(id, "ann"))?.role).toBe("owner");
    expect((await seatOf(id, "lead"))?.role).toBe("moderator");
    const threads = await db().select().from(schema.clubThreads);
    expect(Object.fromEntries(threads.map((t) => [t.id, t.authorId]))).toEqual({
      "t-chapter": "ann",
      "t-general": "lead",
    });
    const [told] = await db()
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.type, "club_ownership"));
    expect(told.userId).toBe("ann");
    expect((await post(`/reads/${id}/finish`, "lead")).status).toBe(403);
  });

  it("a read with a price goes only to someone who can be paid; a read of your own release to no one", async () => {
    const id = await seedRead("lead", "book", [-1]);
    await post(`/reads/${id}/join`, "ann");
    await setRead(id, { priceCents: 650, currency: "usd", priceKind: "once" });
    expect((await post(`/reads/${id}/hand-over`, "lead", { userId: "ann" })).body.code).toBe(
      "payouts_required",
    );
    await seedChapters("rel", 1, { slug: "r_rel", sourceType: "release", addedBy: "lead" });
    const own = await seedRead("lead", "rel", [-1]);
    await post(`/reads/${own}/join`, "ann");
    expect((await post(`/reads/${own}/hand-over`, "lead", { userId: "ann" })).status).toBe(409);
  });

  it("the next read: a draft that invites every seat, who see it once it is published and join without asking", async () => {
    const id = await seedRead("lead", "book", [-1], {
      visibility: "private",
      memberApproval: true,
    });
    await setSeat(id, "ann", { status: "active", joinedAt: new Date() });
    await setSeat(id, "bob", { status: "left" });
    const next = await post<Read>(`/reads/${id}/next`, "lead", { title: "Next", bookId: "book" });
    expect(next.status).toBe(201);
    const nextId = next.body.read.id;
    expect(next.body.read).toMatchObject({
      state: "draft",
      visibility: "private",
      memberApproval: true,
    });
    expect(await status(nextId, "ann")).toBe("invited");
    expect(await seatOf(nextId, "bob")).toBeNull();
    const mine = async () =>
      (await api<{ reads: W.MyReadCard[] }>("/reads/mine", { user: "ann" })).body.reads.map(
        (r) => r.id,
      );
    expect(await mine()).toEqual([id]);
    expect((await page(nextId, "ann")).status).toBe(404);
    expect((await post(`/reads/${nextId}/join`, "ann")).status).toBe(404);

    await api(`/reads/${nextId}/schedule`, {
      method: "PUT",
      user: "lead",
      body: { chapters: [{ chapterId: "book-1", opensAt: null }] },
    });
    await post(`/reads/${nextId}/publish`, "lead");
    expect((await mine()).sort()).toEqual([id, nextId].sort());
    expect(((await page(nextId, "ann")).body as W.ReadPublicPage).seat?.status).toBe("invited");
    // The invitation is the leader's approval and the link at once.
    expect((await post<W.JoinResult>(`/reads/${nextId}/join`, "ann")).body.seat.status).toBe(
      "active",
    );
    // Declining an invitation is leaving it.
    await setSeat(nextId, "cy", { status: "invited" });
    expect((await leave(nextId, "cy")).status).toBe(200);
    expect(await status(nextId, "cy")).toBe("left");
  });

  it("deleting the leader's account hands each read to someone, with everything the leader started in it", async () => {
    const id = await seedRead("lead", "book", [-1]);
    const draft = await seedRead("lead", "book", [1], {}, false);
    const alone = await seedRead("lead", "book", [-1]);
    for (const who of ["co", "ann"]) await post(`/reads/${id}/join`, who);
    await post(`/reads/${id}/seats/co/role`, "lead", { role: "moderator" });
    await db()
      .insert(schema.clubThreads)
      .values({ id: "t", clubId: id, authorId: "lead", title: "Hello" });
    await db().insert(schema.clubPosts).values({ threadId: "t", authorId: "ann", content: "Hi." });

    const { body } = await api<{ clubs: W.ClubHandover[] }>("/account/clubs", { user: "lead" });
    const of = (readId: string) => body.clubs.find((r) => r.clubId === readId);
    expect(of(id)).toMatchObject({ outcome: "hand_over", suggested: "co", refundCents: 0 });
    expect(of(id)?.candidates.map((c) => c.userId)).toEqual(["co", "ann"]);
    expect(of(draft)).toMatchObject({ outcome: "cancel", candidates: [] });
    expect(of(alone)).toMatchObject({ outcome: "cancel", candidates: [] });

    const del = (successors: Record<string, string | null>) =>
      api("/account", { method: "DELETE", user: "lead", body: { successors } });
    expect((await del({ [id]: "cy" })).status).toBe(422); // no seat: refused, nothing deleted
    expect((await del({ nope: "ann" })).status).toBe(422);
    expect(await seatOf(id, "lead")).not.toBeNull();
    expect((await del({ [id]: "ann" })).status).toBe(204);

    const [read] = await db().select().from(schema.clubs);
    expect(read).toMatchObject({ id, creatorId: "ann" }); // the other two went with the account
    expect((await seatOf(id, "ann"))?.role).toBe("owner");
    expect(await seatOf(id, "lead")).toBeNull();
    const [thread] = await db().select().from(schema.clubThreads);
    expect(thread.authorId).toBe("ann");
    expect(await db().select().from(schema.clubPosts)).toHaveLength(1); // ann's reply survives
  });
});
