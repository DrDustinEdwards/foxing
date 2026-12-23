import { ACCOUNT_EXPORT_KEYS, deleteAccount, exportAccount, readTalk, schema } from "@foxing/core";
import { beforeEach, describe, expect, it } from "vitest";
import { noMoney, seedBook, seedUser, db, wipe } from "./test-api";

// Every one of the export's reads runs on the real schema, for the caller's rows only. That no table is left out is
// packages/core/test/account-export.test.ts.
beforeEach(wipe);

describe("account export payload", () => {
  it("returns an array key for every user-owned table", async () => {
    const data = await exportAccount(db(), "no-such-user-id");

    expect(Object.keys(data).sort()).toEqual([...ACCOUNT_EXPORT_KEYS].sort());
    for (const key of ACCOUNT_EXPORT_KEYS) {
      expect(Array.isArray(data[key])).toBe(true);
    }
  });

  it("exports a person's own rows, and keeps their orders without them on deletion", async () => {
    await seedBook("b0");
    for (const userId of ["buyer", "other"]) {
      await seedUser(userId);
      await db()
        .insert(schema.orders)
        .values({
          id: `order-${userId}`,
          userId,
          kind: "plus",
          priceKind: "monthly",
          amountCents: 799,
          currency: "usd",
        });
      await db().insert(schema.userBooks).values({ userId, bookId: "b0", status: "want" });
      await db()
        .insert(schema.annotations)
        .values({ userId, bookId: "b0", type: "note", body: userId });
      await db()
        .insert(schema.readingGoals)
        .values({ userId, type: "books", target: 5, periodType: "year", year: 2026 });
    }
    const data = await exportAccount(db(), "buyer");
    for (const key of ["orders", "userBooks", "annotations", "readingGoals"] as const)
      expect(data[key], key).toEqual([expect.objectContaining({ userId: "buyer" })]);

    await deleteAccount(db(), "buyer", {}, noMoney());
    const kept = await db().select().from(schema.orders);
    expect(kept.map((o) => [o.id, o.userId, o.amountCents])).toEqual([
      ["order-buyer", null, 799],
      ["order-other", "other", 799],
    ]);
  });

  it("leaves what others took part in when a member's account goes, and nothing of the member", async () => {
    for (const id of ["lead", "gone", "stays"]) await seedUser(id);
    await seedBook("b1");
    await db().insert(schema.readingLists).values({ id: "want", userId: "gone", title: "Want" });
    await db().insert(schema.clubs).values({
      id: "c1",
      name: "The read",
      creatorId: "lead",
      currentBookId: "b1",
      publishedAt: new Date(),
      wantListId: "want",
    });
    const mine = { clubId: "c1", authorId: "gone" };
    await db()
      .insert(schema.clubThreads)
      .values([
        { id: "answered", title: "Answered", ...mine },
        { id: "alone", title: "Alone", ...mine },
      ]);
    await db()
      .insert(schema.clubPosts)
      .values([
        { id: "p1", threadId: "answered", authorId: "gone", content: "mine" },
        {
          id: "p2",
          threadId: "answered",
          authorId: "stays",
          content: "theirs",
          parentPostId: "p1",
        },
      ]);
    await db()
      .insert(schema.clubPolls)
      .values({ id: "poll", clubId: "c1", createdBy: "gone", title: "Next?", options: [] });
    const note = { bookId: "b1", clubId: "c1", type: "note", visibility: "club" };
    await db()
      .insert(schema.annotations)
      .values([{ id: "n1", userId: "gone", body: "mine", ...note }]);
    await db()
      .insert(schema.annotations)
      .values([{ id: "n2", userId: "stays", body: "theirs", parentId: "n1", ...note }]);
    expect((await exportAccount(db(), "gone")).readingLists).toEqual([]);

    await deleteAccount(db(), "gone", {}, noMoney());
    const threads = await db().select().from(schema.clubThreads);
    await db().insert(schema.clubMembers).values({ clubId: "c1", userId: "lead", role: "owner" });
    // The leader's to look after, and nobody's name on it.
    expect(threads.map((t) => [t.id, t.authorId, t.authorGone])).toEqual([
      ["answered", "lead", true],
    ]);
    const [shown] = (await readTalk.readThreads(db(), "lead", "c1")).threads;
    expect(shown).toMatchObject({ title: "Answered", author: null });
    const posts = await db().select().from(schema.clubPosts);
    expect(posts.map((p) => [p.id, p.parentPostId])).toEqual([["p2", null]]);
    expect((await db().select().from(schema.clubPolls))[0].createdBy).toBe("lead");
    expect((await db().select().from(schema.readingLists))[0].userId).toBe("lead");
    const notes = await db().select().from(schema.annotations);
    expect(notes.map((n) => n.id)).toEqual(["n2"]);
    const changes = await db().select().from(schema.syncChanges);
    expect(changes.filter((c) => c.userId === "gone")).toEqual([]);
  });
});
