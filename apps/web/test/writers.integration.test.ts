import { env } from "cloudflare:test";
import {
  canOpenBookFile,
  dailyMessage,
  readGate,
  releasesDomain,
  schema,
  views,
} from "@foxing/core";
import type { MyWriterPage, Order, ReleasePage, WriterPage, WritersIndex } from "@foxing/types";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  adult,
  buySeat,
  DAY,
  db,
  type Fake,
  fakeStripe,
  json,
  leaderOf,
  orderOf,
  paid,
  paymentsOf,
  post,
  seatOf,
  sweep,
} from "./money";
import { callApi, seedUser } from "./test-api";

// How writers earn, against local D1 and R2: the writer's page and what it opens to whom, the monthly membership on the seats and
// orders reads already use, followers and the emails they share, recommendations, the lists, the daily message and the text export.

let f: Fake;
const as = (user: string | undefined, path: string, method = "GET", body?: unknown) =>
  callApi(f.api, path, { method, user, body });
const PAGE = { about: "Sea stories.", adultsOnly: false, isOpen: true, price: { cents: 500 } };
const setPage = (over: object = {}, user = "ada") =>
  as(user, "/writers/me", "PUT", { ...PAGE, ...over });

/** An adult writer who can be paid, with an open page and a membership. */
async function writer(id = "ada", over: object = {}) {
  await adult(id);
  await db()
    .insert(schema.leaderAccounts)
    .values({
      userId: id,
      stripeAccountId: `acct_${id}`,
      status: "enabled",
      payoutsEnabled: true,
      currency: "usd",
    });
  const res = await setPage(over, id);
  expect(res.status).toBe(200);
  return (await json<MyWriterPage>(res)).page!.id;
}

/** A release with this many ready chapters, said not to be in KDP Select. */
async function release(chapters = 3, user = "ada", title = "The Salt Road") {
  const rights = { basis: "own_work", statement: "I wrote it." };
  const made = await as(user, "/releases", "POST", {
    title,
    author: "Ada",
    language: "en",
    aiAllowed: false,
    rights,
  });
  const { book } = (await json<{ release: ReleasePage }>(made)).release;
  const ids: string[] = [];
  for (let i = 1; i <= chapters; i++) {
    const res = await as(user, `/releases/${book.id}/chapters`, "POST", {
      title: `Chapter ${i}`,
      format: "markdown",
      content: `Words of chapter ${i}.`,
      status: "ready",
    });
    ids.push((await json<{ chapter: { id: string } }>(res)).chapter.id);
  }
  await as(user, `/releases/${book.id}`, "PATCH", { notInSelect: true });
  return { ...book, ids };
}

const putOn = (
  book: { id: string; ids: string[] },
  over: object = {},
  days: (number | null)[] = book.ids.map(() => 0),
  user = "ada",
) =>
  as(user, `/releases/${book.id}/page`, "PUT", {
    freeChapters: 1,
    freeAfterDays: null,
    priceCents: null,
    chapters: book.ids.map((chapterId, i) => ({
      chapterId,
      opensAt: days[i] === null ? null : Date.now() + days[i]! * DAY,
    })),
    ...over,
  });

const opens = (
  viewer: string | null,
  book: { slug: string; ids: string[] },
  at = Date.now() + 1000,
) =>
  Promise.all(
    book.ids.map((id) => canOpenBookFile(db(), viewer, book.slug, `ch-${id}.xhtml`, new Date(at))),
  );
const pageOf = async (viewer?: string, name = "ada") => {
  const res = await as(viewer, `/writers/${name}`);
  return res.ok ? json<WriterPage>(res) : null;
};

beforeEach(async () => {
  for (const t of [schema.reports, schema.blocks, schema.follows, schema.writerRecommendations])
    await db().delete(t);
  f = fakeStripe();
  // One writer does more than a minute's writes across these tests; without a counter every one passes.
  const { fetch } = f.api;
  f.api.fetch = (req) => fetch(req, { ...env, RATE_LIMITER: undefined } as never);
});

describe("a writer's page", () => {
  it("opens the first chapters to anyone and the rest to members, through the one gate", async () => {
    const id = await writer();
    const book = await release();
    expect((await putOn(book, {}, [0, 0, 5])).status).toBe(200);
    expect(await opens(null, book)).toEqual([true, false, false]);
    await buySeat(f, id, "mem");
    expect(await opens("mem", book)).toEqual([true, true, false]);
    expect(await opens("mem", book, Date.now() + 6 * DAY)).toEqual([true, true, true]);
    // A visitor's contents list names no chapter they may not open.
    const manifest = await releasesDomain.releaseIndexFile(
      db(),
      env.MEDIA,
      null,
      book.slug,
      "manifest.json",
    );
    expect(manifest).toContain(book.ids[0]);
    expect(manifest).not.toContain(book.ids[1]);

    const seen = (await pageOf())!;
    expect(seen.price).toEqual({ cents: 500, currency: "usd", kind: "monthly" });
    expect(seen.books[0].chapters.map((c) => c.isOpen)).toEqual([true, false, false]);
    expect((await pageOf("mem"))!.viewer.seat).toMatchObject({ status: "active" });

    // A member who leaves is charged no more and reads what a visitor reads.
    expect((await as("mem", `/reads/${id}/seats/me`, "DELETE")).status).toBeLessThan(300);
    expect(await opens("mem", book)).toEqual([true, false, false]);
  });

  it("opens the reader at the chapter a link names, unless it is closed or the reader's place is in it", async () => {
    const id = await writer();
    const book = await release(2);
    await putOn(book, { freeAfterDays: 0 }, [0, 5]);
    await seedUser("fan");
    const at = async (chapter: string) =>
      (await views.readerPage(db(), "fan", book.slug, chapter))!.initialLocator;
    expect(await at(book.ids[0])).toMatchObject({ href: `ch-${book.ids[0]}.xhtml` });
    expect(await at(book.ids[1])).toBeNull();
    const progress = { href: `ch-${book.ids[0]}.xhtml`, locations: { progression: 0.4 } };
    await db()
      .insert(schema.userBooks)
      .values({ userId: "fan", bookId: book.id, status: "reading", progress });
    expect(await at(book.ids[0])).toEqual(progress);
    // A message names a chapter by the page's own row.
    expect(await views.writerChapterPath(db(), id, book.ids[0])).toBe(
      `/read/${book.slug}?chapter=${book.ids[0]}`,
    );
    expect(await views.sitemapWriters(db())).toMatchObject([{ username: "ada" }]);
  });

  it("frees later chapters after the days the writer chose, and a late chapter from when it was ready", async () => {
    await writer("ada", { price: null });
    const book = await release();
    await putOn(book, { freeAfterDays: 7 });
    expect(await opens(null, book)).toEqual([true, false, false]);
    expect(await opens(null, book, Date.now() + 8 * DAY)).toEqual([true, true, true]);
    await db()
      .update(schema.bookChapters)
      .set({ readyAt: new Date(Date.now() + 3 * DAY) })
      .where(eq(schema.bookChapters.id, book.ids[1]));
    expect(await opens(null, book, Date.now() + 8 * DAY)).toEqual([true, false, true]);
    await putOn(book, { freeAfterDays: 0 });
    expect(await opens(null, book, Date.now() + 4 * DAY)).toEqual([true, true, true]);
  });

  it("keeps the day of a chapter that has opened, and leaves another book's days alone", async () => {
    await writer();
    const [one, two] = [await release(2), await release(1, "ada", "Two")];
    await putOn(one);
    await putOn(two);
    await putOn(one, {}, [9, null]);
    expect(await opens("ada", one)).toEqual([true, true]);
    const rows = await db().select().from(schema.readChapters);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.opensAt! <= new Date())).toBe(true);
  });

  it("asks for the KDP Select answer first, and closes the book everywhere when it goes in", async () => {
    const id = await writer();
    const book = await release();
    await as("ada", `/releases/${book.id}`, "PATCH", { notInSelect: false });
    const refused = await putOn(book);
    expect(refused.status).toBe(422);
    expect(await refused.text()).toContain("KDP Select");
    await as("ada", `/releases/${book.id}`, "PATCH", { notInSelect: true });
    await putOn(book);
    await buySeat(f, id, "mem");
    expect(await opens("mem", book)).toEqual([true, true, true]);
    await as("ada", `/releases/${book.id}`, "PATCH", { notInSelect: false });
    expect(await opens("mem", book)).toEqual([false, false, false]);
    expect(await opens(null, book)).toEqual([false, false, false]);

    // A read of the book needs the same answer.
    const made = await post(f, "/reads", "ada", {
      title: "Weekly",
      bookId: book.id,
      timezone: "UTC",
    });
    const { read } = await json<{ read: { id: string } }>(made);
    const page = await json<{ leading: { publishNeeds: string[] } }>(
      await as("ada", `/reads/${read.id}`),
    );
    expect(page.leading.publishNeeds).toContain("not_in_select");
  });

  it("is for adults only when the writer says so", async () => {
    await writer("ada", { adultsOnly: true });
    const book = await release();
    await putOn(book);
    await seedUser("kid");
    await adult("grown");
    expect((await opens(null, book))[0]).toBe(false);
    expect((await opens("kid", book))[0]).toBe(false);
    expect((await opens("grown", book))[0]).toBe(true);
    const listed = async (user?: string) =>
      (await json<WritersIndex>(await as(user, "/writers"))).newest.length;
    expect([await listed(), await listed("kid"), await listed("grown")]).toEqual([0, 0, 1]);
  });

  it("closed, it is gone for visitors and kept for members", async () => {
    const id = await writer();
    const book = await release();
    await putOn(book);
    await buySeat(f, id, "mem");
    await setPage({ isOpen: false });
    expect(await pageOf()).toBeNull();
    expect(await opens(null, book)).toEqual([false, false, false]);
    expect((await pageOf("mem"))?.id).toBe(id);
    expect(await opens("mem", book)).toEqual([true, true, true]);
    await adult("late");
    expect((await post(f, `/reads/${id}/join`, "late")).status).toBe(404);
  });
});

describe("the membership", () => {
  it("needs a writer who is 18 and can be paid", async () => {
    await seedUser("ada");
    expect(await (await setPage()).text()).toContain("adult_required");
    await db()
      .update(schema.profiles)
      .set({ adultConfirmedAt: new Date() })
      .where(eq(schema.profiles.id, "ada"));
    expect(await (await setPage()).text()).toContain("payouts_required");
    expect((await setPage({ price: null })).status).toBe(200);
    expect(await leaderOf("ada")).toBeUndefined();
  });

  it("ends at the end of the paid month when the writer stops offering it", async () => {
    const id = await writer();
    const orderId = await buySeat(f, id, "mem");
    await db()
      .update(schema.orders)
      .set({ stripeSubscriptionId: "sub_mem" })
      .where(eq(schema.orders.id, orderId));
    expect((await setPage({ price: null })).status).toBe(200);
    expect(f.asked.ended).toEqual([{ id: "sub_mem", when: "period_end" }]);
    expect((await seatOf(id, "mem")).status).toBe("active");
    await adult("late");
    expect((await post(f, `/reads/${id}/join`, "late")).status).toBe(409);
  });

  it("is no read: not in anyone's reads or clubs, with no talk, and not changed as one", async () => {
    const id = await writer();
    await buySeat(f, id, "mem");
    for (const user of ["ada", "mem"]) {
      expect(await views.myReads(db(), user)).toEqual([]);
      expect(await views.myBookClubs(db(), user)).toEqual([]);
    }
    expect(await views.listedBookClubs(db())).toEqual([]);
    expect(await readGate(db(), "mem", id)).toBeNull();
    expect(await views.pageKind(db(), id, "mem")).toEqual({ kind: "writer", slug: "ada" });
    const refused = await Promise.all([
      as("ada", `/reads/${id}`, "PATCH", { title: "X" }),
      post(f, `/reads/${id}/finish`, "ada"),
      post(f, `/reads/${id}/cancel`, "ada"),
    ]);
    expect(refused.map((r) => r.status)).toEqual([404, 404, 404]);
  });

  it("goes with the writer's account, and a member with no chapter since they paid gets the month back", async () => {
    const id = await writer();
    await buySeat(f, id, "mem");
    const res = await as("ada", "/account", "DELETE");
    expect(res.status).toBeLessThan(300);
    expect(f.asked.refunds).toHaveLength(1);
    expect(await db().select().from(schema.clubs)).toHaveLength(0);
  });
});

describe("a writer's money", () => {
  const give = (user: string, id: string, amountCents = 1000) =>
    post(f, `/reads/${id}/give`, user, { amountCents });

  it("pays the writer 90% of a membership, and comes back to the writer's page", async () => {
    const id = await writer();
    const orderId = await buySeat(f, id, "mem");
    expect(f.asked.sessions[0]).toMatchObject({
      line: { name: "Membership: ada", amountCents: 500, monthly: true },
      successUrl: expect.stringContaining(`/writers/ada?order=${orderId}`),
      cancelUrl: expect.stringMatching(/\/writers\/ada$/),
    });
    // $5.00 less the 59 cent card fee, and nine tenths of that.
    expect((await paymentsOf(orderId))[0]).toMatchObject({ transferCents: 396, feeCents: 45 });
  });

  it("takes a support payment from anyone who sees the page, membership or none", async () => {
    const id = await writer("ada", { price: null });
    expect((await pageOf("ann"))!.takesSupport).toBe(true);
    await seedUser("ann");
    expect(await (await give("ann", id)).text()).toContain("adult_required");
    await db()
      .update(schema.profiles)
      .set({ adultConfirmedAt: new Date() })
      .where(eq(schema.profiles.id, "ann"));
    const res = await give("ann", id);
    expect(res.status).toBe(200);
    const { orderId } = await json<{ orderId: string }>(res);
    expect(f.asked.sessions[0]).toMatchObject({
      line: { name: "For ada", amountCents: 1000, monthly: false },
      cancelUrl: expect.stringMatching(/\/writers\/ada$/),
    });
    await paid(f, orderId);
    await sweep(f);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ transferCents: 846, feeCents: 95 });
    expect(await orderOf(orderId)).toMatchObject({ kind: "give", status: "paid" });
    // It is no seat: the giver is not a member.
    expect(await seatOf(id, "ann")).toBeUndefined();

    expect((await give("ada", id)).status).toBe(409);
    expect((await give("ann", id, 50)).status).toBe(422);
  });

  it("takes none on a closed page from a visitor, across a block, or for a writer who cannot be paid", async () => {
    const id = await writer();
    await buySeat(f, id, "mem");
    await adult("ann");
    await setPage({ isOpen: false });
    expect((await give("ann", id)).status).toBe(404);
    expect((await give("mem", id)).status).toBe(200);
    await setPage();
    for (const [blockerId, blockedId] of [
      ["ada", "ann"],
      ["ann", "ada"],
    ]) {
      await db().delete(schema.blocks);
      await db().insert(schema.blocks).values({ blockerId, blockedId });
      expect((await give("ann", id)).status).toBe(404);
    }
    // Someone the writer removed is not blocked, and still gives nothing.
    expect((await post(f, `/reads/${id}/seats/mem/ban`, "ada")).status).toBeLessThan(300);
    expect((await give("mem", id)).status).toBe(404);
    expect((await pageOf("mem"))!.takesSupport).toBe(false);

    await adult("bo");
    await setPage({ price: null }, "bo");
    expect((await pageOf("ann", "bo"))!.takesSupport).toBe(false);
    const page = await db().select().from(schema.clubs).where(eq(schema.clubs.creatorId, "bo"));
    expect(await (await give("ann", page[0].id)).text()).toContain("payouts_required");
  });

  it("gives a member the month back only while no chapter has truly opened since they paid", async () => {
    const id = await writer();
    const book = await release();
    await putOn(book, {}, [5, 5, 5]);
    const first = await buySeat(f, id, "mem");
    const second = await buySeat(f, id, "nan");
    await db()
      .update(schema.orderPayments)
      .set({ paidAt: new Date(Date.now() - 2 * DAY) });
    // Dated yesterday, but still a draft: it has not opened.
    const chapter = eq(schema.bookChapters.id, book.ids[0]);
    await db()
      .update(schema.readChapters)
      .set({ opensAt: new Date(Date.now() - DAY) })
      .where(eq(schema.readChapters.chapterId, book.ids[0]));
    await db().update(schema.bookChapters).set({ status: "draft" }).where(chapter);
    expect((await post(f, `/orders/${first}/refund`, "mem")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([{ amountCents: 500 }]);

    // Dated three days ago and ready an hour ago: it opened an hour ago, in the month already paid for.
    await db()
      .update(schema.readChapters)
      .set({ opensAt: new Date(Date.now() - 3 * DAY) })
      .where(eq(schema.readChapters.chapterId, book.ids[0]));
    await db()
      .update(schema.bookChapters)
      .set({ status: "ready", readyAt: new Date(Date.now() - 60 * 60_000) })
      .where(chapter);
    expect((await post(f, `/orders/${second}/refund`, "nan")).status).toBe(409);
    expect(f.asked.refunds).toHaveLength(1);
    // Taken off the page, the book opened nothing to a member.
    expect((await as("ada", `/releases/${book.id}/page`, "DELETE")).status).toBeLessThan(300);
    expect((await post(f, `/orders/${second}/refund`, "nan")).status).toBe(200);
    expect(f.asked.refunds).toHaveLength(2);
  });

  const buy = (user: string, book: { id: string }) =>
    post(f, `/releases/${book.id}/checkout`, user);
  /** The writer's finished book at $4.99, its first chapter free and the rest for members, bought by `user`. */
  async function bought(user = "ann") {
    await writer();
    const book = await release();
    expect((await putOn(book, { priceCents: 499 })).status).toBe(200);
    await adult(user);
    const { orderId } = await json<{ orderId: string }>(await buy(user, book));
    await paid(f, orderId);
    await sweep(f);
    return { book, orderId };
  }

  it("sells the finished book, keeps 80% for the writer, and opens all of it to its buyer alone", async () => {
    const { book, orderId } = await bought();
    expect(f.asked.sessions[0]).toMatchObject({
      line: { name: "Ebook: The Salt Road", amountCents: 499, monthly: false },
      successUrl: expect.stringContaining(`/writers/ada?order=${orderId}`),
    });
    // $4.99 less the card fee, and eight tenths of that.
    const [payment] = await paymentsOf(orderId);
    const left = 499 - payment.cardFeeCents;
    expect(payment.transferCents).toBe(Math.floor(left * 0.8));
    expect(payment.feeCents).toBe(left - Math.floor(left * 0.8));

    expect(await opens("ann", book)).toEqual([true, true, true]);
    expect(await opens(null, book)).toEqual([true, false, false]);
    expect((await as("ann", `/releases/${book.id}/epub`)).status).toBe(200);
    expect((await pageOf("ann"))!.books[0]).toMatchObject({
      price: { cents: 499, kind: "once" },
      isBought: true,
    });
    const { orders } = await json<{ orders: Order[] }>(await as("ann", "/orders"));
    expect(orders).toMatchObject([
      { kind: "book", book: { title: "The Salt Road" }, refundableCents: 499 },
    ]);
    expect(await db().select().from(schema.userBooks)).toMatchObject([
      { userId: "ann", bookId: book.id, status: "want" },
    ]);
    expect((await buy("ann", book)).status).toBe(409);
    expect((await buy("ada", book)).status).toBe(409);
    // It is no seat: the buyer is not a member.
    expect((await pageOf("ann"))!.viewer.seat).toBeNull();
  });

  it("sells only a book whose chapters are all ready, by a writer who can be paid, to an adult", async () => {
    await writer();
    const book = await release();
    expect((await putOn(book)).status).toBe(200);
    await seedUser("kid");
    expect((await buy("kid", book)).status).toBe(409);
    expect((await putOn(book, { priceCents: 50 })).status).toBe(422);
    const chapter = eq(schema.bookChapters.id, book.ids[2]);
    await db().update(schema.bookChapters).set({ status: "draft" }).where(chapter);
    expect((await putOn(book, { priceCents: 499 })).status).toBe(409);
    await db().update(schema.bookChapters).set({ status: "ready" }).where(chapter);
    expect((await putOn(book, { priceCents: 499 })).status).toBe(200);
    expect(await (await buy("kid", book)).text()).toContain("adult_required");
    // Going into KDP Select ends the sale with the page.
    await as("ada", `/releases/${book.id}`, "PATCH", { notInSelect: false });
    await adult("ann");
    expect((await buy("ann", book)).status).toBe(404);

    await adult("bo");
    await setPage({ price: null }, "bo");
    const theirs = await release(1, "bo");
    expect(await (await putOn(theirs, { priceCents: 499 }, [0], "bo")).text()).toContain(
      "payouts_required",
    );
  });

  it("holds one open checkout for a book, and a changed price waits for it", async () => {
    await writer();
    const book = await release();
    await putOn(book, { priceCents: 499 });
    await adult("ann");
    const first = await json<{ orderId: string }>(await buy("ann", book));
    expect(await json(await buy("ann", book))).toMatchObject({ orderId: first.orderId });
    await putOn(book, { priceCents: 599 });
    expect((await buy("ann", book)).status).toBe(409);
  });

  it("gives a book's price back for seven days to a buyer who finished no more than one chapter", async () => {
    const { book, orderId } = await bought();
    const [{ id: readThroughId }] = await db()
      .insert(schema.readThroughs)
      .values({ userId: "ann", bookId: book.id, startedAt: new Date() })
      .returning();
    const finish = (chapterId: string) =>
      db().insert(schema.readerChapters).values({
        readThroughId,
        userId: "ann",
        bookId: book.id,
        chapterId,
        finishedAt: new Date(),
        source: "done",
      });
    await finish(book.ids[0]);
    await finish(book.ids[1]);
    expect((await post(f, `/orders/${orderId}/refund`, "ann")).status).toBe(409);
    await db()
      .delete(schema.readerChapters)
      .where(eq(schema.readerChapters.chapterId, book.ids[1]));
    const paidAt = (days: number) =>
      db()
        .update(schema.orderPayments)
        .set({ paidAt: new Date(Date.now() - days * DAY) });
    await paidAt(8);
    expect((await post(f, `/orders/${orderId}/refund`, "ann")).status).toBe(409);
    await paidAt(6);
    expect((await post(f, `/orders/${orderId}/refund`, "ann")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([{ amountCents: 499 }]);
    expect(await opens("ann", book)).toEqual([true, false, false]);
    // They may buy it again.
    expect((await buy("ann", book)).status).toBe(200);
  });

  it("leaves a bought book with its buyer when the writer withdraws it or leaves, until Foxing takes it down", async () => {
    const { book, orderId } = await bought();
    const sweepFiles = () => releasesDomain.sweepWithdrawnReleases(db(), env.MEDIA);
    expect(await json(await as("ada", `/releases/${book.id}`, "DELETE"))).toEqual({
      withdrawn: true,
    });
    expect(await sweepFiles()).toBe(0);
    expect(await opens("ann", book)).toEqual([true, true, true]);
    expect(await opens(null, book)).toEqual([false, false, false]);

    expect((await as("ada", "/account", "DELETE")).status).toBeLessThan(300);
    expect(f.asked.refunds).toHaveLength(0);
    expect(await sweepFiles()).toBe(0);
    expect((await as("ann", `/releases/${book.id}/epub`)).status).toBe(200);

    await db()
      .update(schema.orderPayments)
      .set({ paidAt: new Date(Date.now() - 60 * DAY) });
    expect((await post(f, `/orders/${orderId}/refund`, "ann")).status).toBe(409);
    await releasesDomain.withdrawReleaseAsAdmin(db(), book.id);
    expect(await opens("ann", book)).toEqual([false, false, false]);
    expect((await post(f, `/orders/${orderId}/refund`, "ann")).status).toBe(200);
    // With the writer and their page gone, their share is still taken back.
    await sweep(f);
    const [payment] = await paymentsOf(orderId);
    expect(payment.reversedCents + payment.debtCents).toBeGreaterThanOrEqual(
      payment.transferCents!,
    );
    expect(await sweepFiles()).toBe(1);
  });

  it("clears the files of a leaving writer's unsold books", async () => {
    await writer();
    const book = await release();
    expect((await as("ada", "/account", "DELETE")).status).toBeLessThan(300);
    expect(await releasesDomain.sweepWithdrawnReleases(db(), env.MEDIA)).toBe(1);
    expect((await env.MEDIA.list({ prefix: `reader/${book.slug}/` })).objects).toHaveLength(0);
  });

  it("lets only the writer give a support payment back, and takes the share back with it", async () => {
    const id = await writer();
    await adult("ann");
    const { orderId } = await json<{ orderId: string }>(await give("ann", id));
    await paid(f, orderId);
    await sweep(f);
    expect((await post(f, `/orders/${orderId}/refund`, "ann")).status).toBe(409);
    expect((await post(f, `/orders/${orderId}/refund`, "ada")).status).toBe(200);
    await sweep(f);
    expect(f.asked.refunds).toMatchObject([{ amountCents: 1000 }]);
    expect(f.asked.reversals).toMatchObject([{ amountCents: 846 }]);
  });

  it("sells no gift of a membership, and keeps an open support checkout when the membership ends", async () => {
    const id = await writer();
    await buySeat(f, id, "mem");
    expect((await post(f, `/reads/${id}/gift`, "mem")).status).toBe(409);
    await give("mem", id);
    expect((await setPage({ price: null })).status).toBe(200);
    expect(f.asked.expired).toEqual([]);
  });

  it("takes back nobody who left once the page is closed, and is not an admin's club to delete", async () => {
    const id = await writer();
    await buySeat(f, id, "mem");
    expect((await as("mem", `/reads/${id}/seats/me`, "DELETE")).status).toBeLessThan(300);
    await setPage({ isOpen: false });
    expect((await post(f, `/reads/${id}/checkout`, "mem")).status).toBe(404);
    await adult("admin");
    expect((await as("admin", `/admin/clubs/${id}`, "DELETE")).status).toBe(404);
    expect(await db().select().from(schema.clubs)).toHaveLength(1);
  });
});

describe("a club reading a writer's book", () => {
  it("needs the writer's leave, and gives notes and talk but none of the text", async () => {
    await writer();
    const book = await release();
    await putOn(book);
    await seedUser("lea");
    const start = () =>
      post(f, "/reads", "lea", { title: "Club", bookId: book.id, timezone: "UTC" });
    expect((await start()).status).toBe(404);
    await as("ada", `/releases/${book.id}`, "PATCH", { openToClubs: true });
    const made = await start();
    expect(made.status).toBe(201);
    const { read } = await json<{ read: { id: string } }>(made);
    await db()
      .insert(schema.readChapters)
      .values(
        book.ids.map((chapterId, position) => ({
          clubId: read.id,
          chapterId,
          position,
          opensAt: new Date(Date.now() - 1000),
        })),
      );
    expect((await post(f, `/reads/${read.id}/publish`, "lea")).status).toBe(200);
    expect(await opens("lea", book)).toEqual([true, false, false]);
    const gate = (await readGate(db(), "lea", read.id))!;
    expect(book.ids.map((id) => gate.answers(id).text)).toEqual([true, false, false]);
    expect(gate.answers(book.ids[1]).group).toBe(true);
    // Nor by the writer's own editing door, which co-leaders of the writer's reads may use.
    const text = await as("lea", `/releases/${book.id}/chapters/${book.ids[1]}`);
    expect(text.status).toBe(404);
  });
});

describe("followers", () => {
  it("share an email only by choice and at 18, and the writer downloads each person once", async () => {
    const id = await writer();
    await seedUser("kid");
    await adult("fan");
    await as("kid", "/follows/ada", "PUT");
    const share = (user: string, shareEmail = true) =>
      as(user, "/follows/ada", "PATCH", { shareEmail });
    expect(await (await share("kid")).text()).toContain("adult_required");
    expect((await share("fan")).status).toBe(409); // not following yet
    await as("fan", "/follows/ada", "PUT");
    const emails = async () =>
      (await json<{ emails: { email: string }[] }>(await as("ada", `/reads/${id}/emails`))).emails;
    expect(await emails()).toEqual([]);
    expect((await share("fan")).status).toBe(200);
    await buySeat(f, id, "mem");
    await as("mem", `/reads/${id}/seats/me`, "PATCH", { shareEmail: true });
    await as("mem", "/follows/ada", "PUT");
    await share("mem");
    expect((await emails()).map((e) => e.email).sort()).toEqual([
      "fan@example.com",
      "mem@example.com",
    ]);
    const csv = await (await post(f, `/reads/${id}/emails/export`, "ada")).text();
    expect(csv.trim().split("\n")).toHaveLength(3);
    expect((await as("mem", `/reads/${id}/emails`)).status).toBe(403);
    await share("fan", false);
    expect(await emails()).toHaveLength(1);
  });

  it("hear in the daily message when a chapter is free to them, once", async () => {
    await writer();
    const book = await release();
    await seedUser("fan", "free", { timezone: "UTC", notificationPrefs: { dailyAt: "12:00" } });
    await as("fan", "/follows/ada", "PUT");
    await db()
      .update(schema.follows)
      .set({ createdAt: new Date(Date.now() - 9 * DAY) });
    await putOn(book, { freeAfterDays: 2 });
    const noon =
      Math.floor(Date.now() / DAY) * DAY + DAY / 2 + (Date.now() % DAY > DAY / 2 ? DAY : 0);
    const run = (at: number) => dailyMessage.writeDailyMessages(db(), at + 60_000);
    const told = async () =>
      (await db().select().from(schema.notifications).where(eq(schema.notifications.userId, "fan")))
        .filter((n) => n.dedupeKey?.startsWith("daily:"))
        .map((n) => n.title);
    await run(noon);
    expect(await told()).toEqual(["Today in The Salt Road: Chapter 1"]);
    await run(noon + DAY);
    expect(await told()).toHaveLength(1);
    await run(noon + 2 * DAY);
    expect(await told()).toContain("2 chapters are open in The Salt Road");
  });
});

describe("finding writers", () => {
  it("recommends writers with an open page, never across a block, and shows them after a chapter", async () => {
    await writer();
    await writer("bo", { about: "Ghosts." });
    await seedUser("nobody");
    const set = (usernames: string[]) =>
      as("ada", "/writers/me/recommendations", "PUT", { usernames });
    expect((await set(["nobody"])).status).toBe(404);
    expect((await set(["ada"])).status).toBe(404);
    expect((await set(["bo"])).status).toBe(200);
    expect((await pageOf())!.recommends).toMatchObject([{ username: "bo", about: "Ghosts." }]);
    const book = await release();
    await putOn(book);
    const [row] = await db().select().from(schema.books).where(eq(schema.books.id, book.id));
    expect(await views.afterChapter(db(), null, row)).toMatchObject({
      writer: { username: "ada" },
      hasMembership: true,
      isFollowing: false,
      recommends: [{ username: "bo" }],
    });
    expect(await views.afterChapter(db(), "ada", row)).toBeNull();
    await setPage({ isOpen: false }, "bo");
    expect((await pageOf())!.recommends).toEqual([]);
    await setPage({}, "bo");
    await db().insert(schema.blocks).values({ blockerId: "bo", blockedId: "ada" });
    expect((await set(["bo"])).status).toBe(404);
    expect(await pageOf("bo")).toBeNull();
  });

  it("lists each release once: new by its first chapter, rising by readers and followers of 14 days", async () => {
    await writer();
    await writer("bo");
    const [old, fresh] = [await release(), await release(1, "bo", "Fresh")];
    await putOn(old);
    await putOn(fresh, {}, [0], "bo");
    await db()
      .update(schema.readChapters)
      .set({ opensAt: new Date(Date.now() - 40 * DAY) })
      .where(eq(schema.readChapters.chapterId, old.ids[0]));
    await db()
      .update(schema.bookChapters)
      .set({ readyAt: new Date(Date.now() - 50 * DAY) });
    const lists = async () => {
      const { newest, rising } = await json<WritersIndex>(await as(undefined, "/writers"));
      return [newest, rising].map((l) => l.map((r) => r.book.title));
    };
    expect(await lists()).toEqual([["Fresh", "The Salt Road"], []]);
    await seedUser("fan");
    await seedUser("reader");
    await as("fan", "/follows/bo", "PUT");
    await as("fan", "/follows/ada", "PUT");
    const done = await as("reader", `/books/${old.id}/chapters/${old.ids[0]}/finished`, "PUT");
    expect(done.status).toBeLessThan(300);
    expect((await lists())[1]).toEqual(["The Salt Road", "Fresh"]);
    await db()
      .update(schema.follows)
      .set({ createdAt: new Date(Date.now() - 15 * DAY) });
    expect((await lists())[1]).toEqual(["The Salt Road"]);
  });
});

describe("the writer's own text", () => {
  it("comes out whole, drafts included, to the writer alone", async () => {
    await writer();
    const book = await release(1);
    await as("ada", `/releases/${book.id}/chapters`, "POST", {
      title: "Later",
      format: "markdown",
      content: "Not done <yet>.",
      status: "draft",
    });
    const res = await as("ada", `/releases/${book.id}/text`);
    expect(res.headers.get("content-disposition")).toContain("The-Salt-Road.html");
    const html = await res.text();
    expect(html).toContain("Words of chapter 1.");
    expect(html).toContain("<h2>Later (draft)</h2>");
    expect((await as("mem", `/releases/${book.id}/text`)).status).toBe(404);
  });

  it("is withdrawn, not deleted, once a chapter has opened on the page", async () => {
    await writer();
    const book = await release();
    await putOn(book);
    const res = await as("ada", `/releases/${book.id}`, "DELETE");
    expect(await res.json()).toEqual({ withdrawn: true });
    expect(await opens(null, book)).toEqual([false, false, false]);
    const draft = await release();
    expect(await (await as("ada", `/releases/${draft.id}`, "DELETE")).json()).toEqual({
      withdrawn: false,
    });
  });
});
