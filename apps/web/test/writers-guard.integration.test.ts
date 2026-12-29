import { dailyMessage, releasesDomain, schema, views, writersDomain } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { seedUser, DAY, db, json, seatOf } from "./test-api";
import { adult, buySeat, orderOf, paid, paymentsOf, post, sweep } from "./money";
import {
  as,
  bought,
  buy,
  f,
  freshWriters,
  opens,
  pageOf,
  putOn,
  release,
  writer,
  openEveryChapter,
} from "./writers-kit";

// What a sale or a membership must not give away, keep, or leave running.

beforeEach(freshWriters);

/** A checkout opened for the book and not yet paid. */
async function buying(user = "ann") {
  await writer();
  const book = await release();
  await putOn(book, { priceCents: 499 });
  await adult(user);
  const { orderId } = await json<{ orderId: string }>(await buy(user, book));
  return { book, orderId };
}

describe("a sale that closes while its buyer is paying", () => {
  const closes = {
    "goes into KDP Select": (book: { id: string }) =>
      as("ada", `/releases/${book.id}`, "PATCH", { notInSelect: false }),
    "leaves the page": (book: { id: string }) => as("ada", `/releases/${book.id}/page`, "DELETE"),
    "is withdrawn by Foxing": (book: { id: string }) =>
      releasesDomain.withdrawReleaseAsAdmin(db(), book.id),
  };
  for (const [what, close] of Object.entries(closes))
    it(`gives the money back when the book ${what}`, async () => {
      const { book, orderId } = await buying();
      await close(book);
      await paid(f, orderId);
      await sweep(f);
      expect(await orderOf(orderId)).not.toMatchObject({ status: "paid" });
      expect(f.asked.refunds).toHaveLength(1);
      expect((await paymentsOf(orderId))[0].transferCents ?? 0).toBe(0);
    });
});

describe("a bought book", () => {
  it("never shows its buyer a chapter still being written", async () => {
    const { book } = await bought();
    const res = await as("ada", `/releases/${book.id}/chapters`, "POST", {
      title: "Secret",
      format: "markdown",
      content: "Not yet.",
      status: "draft",
    });
    const { chapter } = await json<{ chapter: { id: string } }>(res);
    expect(await opens("ann", { ...book, ids: [...book.ids, chapter.id] })).toEqual([
      true,
      true,
      true,
      false,
    ]);
    const listed = await (await as("ann", `/books/${book.id}/chapters`)).text();
    expect(listed).not.toContain("Secret");
  });

  it("is sold only while every chapter is written", async () => {
    await writer();
    const book = await release();
    await putOn(book, { priceCents: 499 });
    await db()
      .update(schema.bookChapters)
      .set({ status: "draft" })
      .where(eq(schema.bookChapters.id, book.ids[2]));
    await adult("ann");
    expect((await buy("ann", book)).status).toBe(409);
    expect((await pageOf("ann"))!.books[0].price).toBeNull();
  });

  it("keeps the chapters it was sold with", async () => {
    const { book } = await bought();
    const kept = book.ids.slice(0, 2).map((id) => ({ id, title: "Kept" }));
    const dropped = await as("ada", `/books/${book.id}/chapters`, "PUT", {
      chapters: kept,
      remove: book.ids[2],
    });
    expect(dropped.status).toBe(409);
    expect(await dropped.json()).toMatchObject({ code: "chapter_in_use" });
  });

  it("is a file for its buyer, never for a member who has not bought it", async () => {
    const { book } = await bought();
    const page = (await db().select().from(schema.clubs))[0];
    const publishedAt = new Date();
    await buySeat(f, page.id, "mem");
    expect(await opens("mem", book)).toEqual([true, true, true]);
    expect((await as("mem", `/releases/${book.id}/epub`)).status).toBe(404);
    expect((await as("ann", `/releases/${book.id}/epub`)).status).toBe(200);
    // Nor for a seat in a read of the book that is not its writer's: the member's own read gives them no file.
    await db()
      .insert(schema.clubs)
      .values({ id: "own", name: "Mine", creatorId: "mem", currentBookId: book.id, publishedAt });
    await db()
      .insert(schema.clubMembers)
      .values({ clubId: "own", userId: "mem", role: "owner", status: "active" });
    expect((await as("mem", `/releases/${book.id}/epub`)).status).toBe(404);
  });
});

describe("a membership", () => {
  it("is still shown to its member across a block, so it can be stopped", async () => {
    const id = await writer();
    await buySeat(f, id, "mem");
    await db().insert(schema.blocks).values({ blockerId: "ada", blockedId: "mem" });
    expect((await pageOf("mem"))?.viewer.seat).toBeTruthy();
  });

  it("offers nothing at a chapter's end across a block", async () => {
    await writer();
    const book = await release();
    await putOn(book);
    await adult("ann");
    await db().insert(schema.blocks).values({ blockerId: "ada", blockedId: "ann" });
    const [row] = await db().select().from(schema.books).where(eq(schema.books.id, book.id));
    expect(await views.afterChapter(db(), "ann", row, () => false)).toBeNull();
  });

  it("introduces its members to the writer and never to each other", async () => {
    const id = await writer();
    await buySeat(f, id, "mem");
    await buySeat(f, id, "bo");
    await db()
      .update(schema.profiles)
      .set({ adultConfirmedAt: new Date(), messagesOnAt: new Date() });
    const people = await (await as("mem", "/messages/people")).text();
    expect(people).toContain("ada");
    expect(people).not.toContain('"bo"');
    expect((await as("mem", `/reads/${id}/people`)).status).toBe(404);
  });

  it("gives back the days not had when the writer removes the member", async () => {
    const id = await writer();
    await putOn(await release());
    const orderId = await buySeat(f, id, "mem");
    await db()
      .update(schema.orderPayments)
      .set({ paidAt: new Date(Date.now() - DAY) });
    await db()
      .update(schema.readChapters)
      .set({ opensAt: new Date(Date.now() - 1000) });
    await db()
      .update(schema.orders)
      .set({ periodEnd: new Date(Date.now() + 15 * DAY + 60_000) });
    expect((await post(f, `/reads/${id}/seats/mem/ban`, "ada")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([{ amountCents: 250 }]);
    // Part was given back, so the order stays paid, with the refund written on it and on its payment.
    expect(await orderOf(orderId)).toMatchObject({ status: "paid", refundedCents: 250 });
    expect(await paymentsOf(orderId)).toMatchObject([{ refundedCents: 250 }]);
    expect(await seatOf(id, "mem")).toMatchObject({ status: "banned" });
  });

  it("announces no chapter of a book taken off the page", async () => {
    const id = await writer();
    const book = await release(2);
    await putOn(book, {}, [0, 1]);
    await buySeat(f, id, "mem");
    await as("ada", `/releases/${book.id}/page`, "DELETE");
    for (const day of [0, 1, 2])
      await dailyMessage.writeDailyMessages(db(), Date.now() + day * DAY + 60_000);
    const told = await db().select().from(schema.notifications);
    expect(told.map((n) => n.title).join()).not.toContain("Chapter 2");
  });

  it("can be reported by its member once the page is closed", async () => {
    const id = await writer();
    await buySeat(f, id, "mem");
    await as("ada", "/writers/me", "PUT", {
      about: "Sea stories.",
      adultsOnly: false,
      isOpen: false,
      price: { cents: 500 },
    });
    const res = await as("mem", "/reports", "POST", {
      targetType: "read",
      targetId: id,
      reason: "spam",
    });
    expect(res.status).toBe(201);
  });

  it("says so when the page goes while its price is being taken away", async () => {
    const id = await writer();
    const gone = {
      payoutsEnabled: async () => true,
      closeReadBilling: async () => {
        await db().delete(schema.clubs).where(eq(schema.clubs.id, id));
        return 0;
      },
    };
    await expect(
      writersDomain.saveWriterPage(
        db(),
        { userId: "ada" },
        { about: "Sea stories.", adultsOnly: false, isOpen: true, price: null },
        gone as never,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("ends, with the rest of the page, when an admin closes it", async () => {
    const id = await writer();
    const book = await release();
    await putOn(book, { priceCents: 499 });
    await buySeat(f, id, "mem");
    await adult("admin");
    const close = (body: object) =>
      as("admin", `/admin/releases/${book.id}/close-page`, "POST", body);
    const reason = "Sold what it did not own.";
    const preview = await close({ reason });
    expect(preview.status).toBe(200);
    expect(f.asked.refunds).toHaveLength(0);
    const { confirm } = await json<{ confirm: { token: string } }>(preview);
    expect((await close({ reason, confirm: confirm.token })).status).toBe(200);
    const [audit] = await db()
      .select()
      .from(schema.adminAuditLog)
      .where(eq(schema.adminAuditLog.action, "writer.close"));
    expect(audit.params).toMatchObject({ id: book.id, reason });
    expect(await opens("mem", book)).toEqual([false, false, false]);
    expect(f.asked.refunds).toHaveLength(1);
  });

  it("never opens a whole book by handing someone else's read to its writer", async () => {
    await writer();
    const book = await release();
    await putOn(book);
    await as("ada", `/releases/${book.id}`, "PATCH", { openToClubs: true });
    await seedUser("lea");
    const made = await post(f, "/reads", "lea", {
      title: "Club",
      bookId: book.id,
      timezone: "UTC",
    });
    const { read } = await json<{ read: { id: string } }>(made);
    await openEveryChapter(read.id, book);
    await post(f, `/reads/${read.id}/publish`, "lea");
    await post(f, `/reads/${read.id}/join`, "ada", {});
    expect((await seatOf(read.id, "ada"))?.status).toBe("active");
    const res = await post(f, `/reads/${read.id}/hand-over`, "lea", { userId: "ada" });
    expect(res.status).toBe(409);
    expect(await opens("lea", book)).toEqual([true, false, false]);
  });
});
