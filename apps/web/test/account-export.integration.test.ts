import { env } from "cloudflare:test";
import { ACCOUNT_EXPORT_KEYS, createDb, deleteAccount, exportAccount, schema } from "@foxing/core";
import { describe, expect, it } from "vitest";
import { noMoney, seedBook, seedUser } from "./test-api";

// Structural check on the export payload, run against the real (local) D1 schema.
// It calls the core export function directly with a user id: no forged session, no
// HTTP, no UI claim. It proves the archive has an array key for every registered
// user-owned table even when the user has no rows, so a table cannot silently drop
// out of the export. Row-level GDPR correctness is Fable's independent verification.
describe("account export payload", () => {
  it("returns an array key for every user-owned table", async () => {
    const db = createDb(env.DB);
    const data = await exportAccount(db, "no-such-user-id");

    expect(Object.keys(data).sort()).toEqual([...ACCOUNT_EXPORT_KEYS].sort());
    for (const key of ACCOUNT_EXPORT_KEYS) {
      expect(Array.isArray(data[key])).toBe(true);
    }
  });

  it("exports a person's orders, and keeps them without the person on deletion", async () => {
    const db = createDb(env.DB);
    const now = new Date();
    await db.insert(schema.user).values({
      id: "buyer",
      name: "Buyer",
      email: "buyer@example.com",
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.orders).values({
      id: "order-1",
      userId: "buyer",
      kind: "plus",
      priceKind: "monthly",
      amountCents: 799,
      currency: "usd",
    });
    expect((await exportAccount(db, "buyer")).orders).toHaveLength(1);

    await deleteAccount(db, "buyer", {}, noMoney());
    const kept = await db.select().from(schema.orders);
    expect(kept.map((o) => [o.id, o.userId, o.amountCents])).toEqual([["order-1", null, 799]]);
  });

  it("leaves what others took part in when a member's account goes, and nothing of the member", async () => {
    const db = createDb(env.DB);
    for (const id of ["lead", "gone", "stays"]) await seedUser(id);
    await seedBook("b1");
    await db.insert(schema.readingLists).values({ id: "want", userId: "gone", title: "Want" });
    await db.insert(schema.clubs).values({
      id: "c1",
      name: "The read",
      creatorId: "lead",
      currentBookId: "b1",
      publishedAt: new Date(),
      wantListId: "want",
    });
    const mine = { clubId: "c1", authorId: "gone" };
    await db.insert(schema.clubThreads).values([
      { id: "answered", title: "Answered", ...mine },
      { id: "alone", title: "Alone", ...mine },
    ]);
    await db.insert(schema.clubPosts).values([
      { id: "p1", threadId: "answered", authorId: "gone", content: "mine" },
      { id: "p2", threadId: "answered", authorId: "stays", content: "theirs", parentPostId: "p1" },
    ]);
    await db
      .insert(schema.clubPolls)
      .values({ id: "poll", clubId: "c1", createdBy: "gone", title: "Next?", options: [] });
    const note = { bookId: "b1", clubId: "c1", type: "note", visibility: "club" };
    await db
      .insert(schema.annotations)
      .values([{ id: "n1", userId: "gone", body: "mine", ...note }]);
    await db
      .insert(schema.annotations)
      .values([{ id: "n2", userId: "stays", body: "theirs", parentId: "n1", ...note }]);
    expect((await exportAccount(db, "gone")).readingLists).toEqual([]);

    await deleteAccount(db, "gone", {}, noMoney());
    const threads = await db.select().from(schema.clubThreads);
    expect(threads.map((t) => [t.id, t.authorId])).toEqual([["answered", "lead"]]);
    const posts = await db.select().from(schema.clubPosts);
    expect(posts.map((p) => [p.id, p.parentPostId])).toEqual([["p2", null]]);
    expect((await db.select().from(schema.clubPolls))[0].createdBy).toBe("lead");
    expect((await db.select().from(schema.readingLists))[0].userId).toBe("lead");
    const notes = await db.select().from(schema.annotations);
    expect(notes.map((n) => n.id)).toEqual(["n2"]);
    const changes = await db.select().from(schema.syncChanges);
    expect(changes.filter((c) => c.userId === "gone")).toEqual([]);
  });
});
