import { schema, socialDomain } from "@foxing/core";
import type { PeoplePage } from "@foxing/types";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedUser, testApi, seedBook, db, wipe } from "./test-api";

const call = (path: string, req?: Parameters<typeof callApi>[2]) => callApi(testApi(), path, req);

describe("social API (web -> api -> core -> D1)", () => {
  beforeEach(wipe);

  it("PUT /follows/:id creates the edge and emits one new_follower notification, even when repeated", async () => {
    await seedUser("alice");
    await seedUser("bob");

    const res = await call("/follows/bob", { method: "PUT", user: "alice" });
    expect(res.status).toBe(201);

    const edges = await db()
      .select()
      .from(schema.follows)
      .where(eq(schema.follows.followerId, "alice"));
    expect(edges).toHaveLength(1);
    expect(edges[0].followingId).toBe("bob");

    const notifs = await db()
      .select()
      .from(schema.notifications)
      .where(
        and(eq(schema.notifications.userId, "bob"), eq(schema.notifications.type, "new_follower")),
      );
    expect(notifs).toHaveLength(1);

    await call("/follows/bob", { method: "PUT", user: "alice" });
    // Unfollowing and following again is still the one follower.
    await call("/follows/bob", { method: "DELETE", user: "alice" });
    await call("/follows/bob", { method: "PUT", user: "alice" });
    const again = await db()
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, "bob"));
    expect(again).toHaveLength(1);
  });

  it("cannot follow yourself", async () => {
    await seedUser("alice");
    const res = await call("/follows/alice", { method: "PUT", user: "alice" });
    expect(res.status).toBe(422);
  });

  it.each([
    ["private", { ratingHalf: 8, review: "Loved it", visibility: "private" }, []],
    ["public", { ratingHalf: 9, review: "A masterpiece", visibility: "public" }, ["reviewed"]],
    ["friends", { ratingHalf: 7, visibility: "friends" }, ["rated"]],
  ])(
    "a %s diary entry emits the matching activity event, private none",
    async (visibility, body, types) => {
      await seedUser("alice");
      await seedBook("b1");
      const res = await call("/diary", {
        method: "POST",
        user: "alice",
        body: { bookId: "b1", ...body },
      });
      expect(res.status).toBe(201);
      const events = await db()
        .select()
        .from(schema.activityEvents)
        .where(eq(schema.activityEvents.userId, "alice"));
      expect(events.map((e) => e.type)).toEqual(types);
      for (const e of events) expect(e.visibility).toBe(visibility);
    },
  );

  it("lists a day's diary entries with the one last changed first", async () => {
    await seedUser("alice");
    await seedBook("b1");
    const logDate = new Date("2026-05-01");
    await db()
      .insert(schema.diaryEntries)
      .values([
        { id: "d2", userId: "alice", bookId: "b1", logDate, updatedAt: new Date("2026-05-02") },
        { id: "d1", userId: "alice", bookId: "b1", logDate, updatedAt: new Date("2026-05-03") },
      ]);
    const { entries } = (await (await call("/diary", { user: "alice" })).json()) as {
      entries: { id: string }[];
    };
    expect(entries.map((e) => e.id)).toEqual(["d1", "d2"]);
  });

  it("diary create recomputes the book rating aggregate", async () => {
    await seedUser("alice");
    await seedBook("b1");
    await call("/diary", {
      method: "POST",
      user: "alice",
      body: { bookId: "b1", ratingHalf: 8, visibility: "public" },
    });
    const [book] = await db().select().from(schema.books).where(eq(schema.books.id, "b1"));
    expect(book.ratingCount).toBe(1);
    expect(book.weightedRating).toBeCloseTo(4.0, 5);
  });

  it("liking a list writes a reactions row and notifies the owner (not the liker)", async () => {
    await seedUser("alice");
    await seedUser("bob");
    const created = await call("/lists", {
      method: "POST",
      user: "alice",
      body: { title: "Alice's list", isPublic: true },
    });
    const { list } = (await created.json()) as { list: { id: string } };

    const res = await call("/reactions", {
      method: "PUT",
      user: "bob",
      body: { targetType: "reader_list", targetId: list.id, kind: "like" },
    });
    expect(res.status).toBe(201);

    const reactions = await db()
      .select()
      .from(schema.reactions)
      .where(
        and(eq(schema.reactions.targetType, "reader_list"), eq(schema.reactions.targetId, list.id)),
      );
    expect(reactions).toHaveLength(1);
    expect(reactions[0].userId).toBe("bob");

    const aliceNotifs = await db()
      .select()
      .from(schema.notifications)
      .where(
        and(eq(schema.notifications.userId, "alice"), eq(schema.notifications.type, "reaction")),
      );
    expect(aliceNotifs).toHaveLength(1);

    // A private list answers like a missing one.
    const hidden = await call("/lists", {
      method: "POST",
      user: "alice",
      body: { title: "Hidden", isPublic: false },
    });
    const { list: priv } = (await hidden.json()) as { list: { id: string } };
    const denied = await call("/reactions", {
      method: "PUT",
      user: "bob",
      body: { targetType: "reader_list", targetId: priv.id, kind: "like" },
    });
    expect(denied.status).toBe(404);
    // So does a public list once its owner's whole profile is private, and a note the check is holding.
    await seedBook("b-held");
    await db().insert(schema.annotations).values({
      id: "held",
      userId: "alice",
      bookId: "b-held",
      type: "note",
      body: "Waiting",
      visibility: "public",
      heldAt: new Date(),
    });
    const like = (targetType: string, targetId: string) =>
      call("/reactions", {
        method: "PUT",
        user: "bob",
        body: { targetType, targetId, kind: "like" },
      });
    expect((await like("annotation", "held")).status).toBe(404);
    expect((await call(`/lists/${list.id}`, { user: "bob" })).status).toBe(200);
    await db()
      .update(schema.profiles)
      .set({ visibility: { profile: "private" } })
      .where(eq(schema.profiles.id, "alice"));
    expect((await call(`/lists/${list.id}`, { user: "bob" })).status).toBe(404);
    expect((await like("reader_list", list.id)).status).toBe(404);
  });

  it("a list keeps its books in the order they were added", async () => {
    await seedUser("alice");
    const created = await call("/lists", {
      method: "POST",
      user: "alice",
      body: { title: "Mine" },
    });
    const { list } = (await created.json()) as { list: { id: string } };
    // Ids that sort against the order of adding, so only added_at can put them right.
    for (const bookId of ["b-z", "b-m", "b-a"]) {
      await seedBook(bookId);
      await call(`/lists/${list.id}/books`, { method: "PUT", user: "alice", body: { bookId } });
      await new Promise((later) => setTimeout(later, 2));
    }
    const rows = await db()
      .select()
      .from(schema.readingListBooks)
      .orderBy(schema.readingListBooks.position, schema.readingListBooks.addedAt);
    expect(rows.map((r) => r.bookId)).toEqual(["b-z", "b-m", "b-a"]);
    expect(rows.every((r) => r.addedAt)).toBe(true);
  });

  it("a public list emits a list_created activity event; a private list does not", async () => {
    await seedUser("alice");
    await call("/lists", {
      method: "POST",
      user: "alice",
      body: { title: "Public", isPublic: true },
    });
    await call("/lists", {
      method: "POST",
      user: "alice",
      body: { title: "Private", isPublic: false },
    });
    const events = () =>
      db()
        .select()
        .from(schema.activityEvents)
        .where(
          and(
            eq(schema.activityEvents.userId, "alice"),
            eq(schema.activityEvents.type, "list_created"),
          ),
        );
    const [line, ...more] = await events();
    expect(more).toHaveLength(0);
    // Its one line follows the list: hidden while private, never told twice, gone with it.
    const path = `/lists/${line.targetId}`;
    const show = (isPublic: boolean) =>
      call(path, { method: "PATCH", user: "alice", body: { isPublic } });
    await show(false);
    expect((await events()).map((e) => e.visibility)).toEqual(["private"]);
    await show(true);
    expect((await events()).map((e) => e.visibility)).toEqual(["public"]);
    await call(path, { method: "DELETE", user: "alice" });
    expect(await events()).toHaveLength(0);
  });

  it("the feed gives every new follower once across its pages (its events: paging.integration.test.ts)", async () => {
    await seedUser("me");
    for (let i = 0; i < 7; i++) {
      await seedUser(`f${i}`);
      await call("/follows/me", { method: "PUT", user: `f${i}` });
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: socialDomain.FeedPage = await socialDomain.getFeed(db(), "me", {
        cursor,
        limit: 3,
      });
      seen.push(...page.items.map((i) => (i.kind === "follower" ? i.notification.id : i.event.id)));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
  });

  it("GET /diary/:id answers a public entry, but not once its author's profile is private (only the author still reads it)", async () => {
    await seedUser("alice");
    await seedUser("carol");
    await seedBook("b1");
    const created = await call("/diary", {
      method: "POST",
      user: "alice",
      body: { bookId: "b1", review: "Public review", visibility: "public" },
    });
    const { entry } = (await created.json()) as { entry: { id: string } };

    expect((await call(`/diary/${entry.id}`)).status).toBe(200); // anonymous
    expect((await call(`/diary/${entry.id}`, { user: "carol" })).status).toBe(200);

    await db()
      .update(schema.profiles)
      .set({ visibility: { profile: "private" } })
      .where(eq(schema.profiles.id, "alice"));

    expect((await call(`/diary/${entry.id}`)).status).toBe(404);
    expect((await call(`/diary/${entry.id}`, { user: "carol" })).status).toBe(404);
    expect((await call(`/diary/${entry.id}`, { user: "alice" })).status).toBe(200);
  });

  it("GET /feed hides a friends-only review from a non-friend follower and shows it to a close friend", async () => {
    await seedUser("alice");
    await seedUser("carol");
    await seedBook("b1");
    await seedBook("b2");
    await call("/follows/alice", { method: "PUT", user: "carol" });
    await call("/diary", {
      method: "POST",
      user: "alice",
      body: { bookId: "b1", review: "Public review", visibility: "public" },
    });
    await call("/diary", {
      method: "POST",
      user: "alice",
      body: { bookId: "b2", review: "Friends only", visibility: "friends" },
    });
    const feedBooks = async () => {
      const res = await call("/feed", { user: "carol" });
      const { rows } = (await res.json()) as { rows: { kind: string; book?: { id: string } }[] };
      return rows
        .filter((r) => r.kind === "activity")
        .map((r) => r.book?.id)
        .sort();
    };

    expect(await feedBooks()).toEqual(["b1"]);
    await db().insert(schema.closeFriends).values({ userId: "alice", friendId: "carol" });
    expect(await feedBooks()).toEqual(["b1", "b2"]);
  });

  it("GET /people gives one list at a time, latest first, in pages, with its total", async () => {
    await seedUser("carol");
    const ids = Array.from({ length: 51 }, (_, i) => `p${String(i).padStart(2, "0")}`);
    for (const [i, id] of ids.entries()) {
      await seedUser(id);
      await db()
        .insert(schema.follows)
        .values({ followerId: id, followingId: "carol", createdAt: new Date(i * 60_000) });
    }
    await call("/follows/p50", { method: "PUT", user: "carol" });
    await call("/close-friends/p50", { method: "PUT", user: "carol" });
    const page = async (query: string) =>
      (await (await call(`/people?${query}`, { user: "carol" })).json()) as PeoplePage;

    const first = await page("list=followers");
    expect(first).toMatchObject({ total: 51, people: { length: 50 } });
    expect(first.people[0]).toMatchObject({ id: "p50", isFollowing: true, isClose: true });
    expect(first.people[1]).toMatchObject({ id: "p49", isFollowing: false, isClose: false });
    const rest = await page(`list=followers&cursor=${first.nextCursor}`);
    expect(rest).toMatchObject({ people: [{ id: "p00" }], nextCursor: null });
    for (const list of ["following", "close"])
      expect(await page(`list=${list}`)).toMatchObject({ total: 1, people: [{ id: "p50" }] });
    expect((await call("/people?list=all", { user: "carol" })).status).toBe(422);
  });

  it("deleting a review takes its feed line with it", async () => {
    await seedUser("alice");
    await seedBook("bk");
    const body = { bookId: "bk", review: "Lovely.", visibility: "public" };
    const made = await call("/diary", { method: "POST", user: "alice", body });
    const { entry } = (await made.json()) as { entry: { id: string } };
    const lines = () =>
      db().$count(schema.activityEvents, eq(schema.activityEvents.type, "reviewed"));
    expect(await lines()).toBe(1);
    await call(`/diary/${entry.id}`, { method: "DELETE", user: "alice" });
    expect(await lines()).toBe(0);
  });

  it("GET /feed still answers, newest first, for a reader who follows more people than D1 binds in one query", async () => {
    // D1 refuses over 100 bound parameters per statement; 150 authors span two chunks, the newest in the last.
    const d = db();
    const authors = Array.from({ length: 150 }, (_, i) => `a${String(i).padStart(3, "0")}`);
    await seedUser("carol");
    for (const id of authors) await seedUser(id);
    const base = Date.UTC(2026, 0, 1);
    for (const [i, id] of authors.entries()) {
      await d.insert(schema.follows).values({ followerId: "carol", followingId: id });
      await d.insert(schema.activityEvents).values({
        id: `e-${id}`,
        userId: id,
        type: "list_created",
        data: {},
        visibility: "public",
        createdAt: new Date(base + i * 60_000),
      });
    }

    const res = await call("/feed", { user: "carol" });
    expect(res.status).toBe(200);
    const { rows } = (await res.json()) as { rows: { kind: string; id: string }[] };
    const activity = rows.filter((r) => r.kind === "activity").map((r) => r.id);
    expect(activity.slice(0, 3)).toEqual(["e-a149", "e-a148", "e-a147"]);
  });

  it("POST /notifications/read marks the named ones, refuses a malformed body, and marks all for a body naming no ids", async () => {
    await seedUser("alice");
    await db()
      .insert(schema.notifications)
      .values(
        ["n1", "n2", "n3"].map((id) => ({ id, userId: "alice", type: "new_follower", title: id })),
      );
    const unread = async () =>
      (await db().select().from(schema.notifications).where(eq(schema.notifications.isRead, false)))
        .map((n) => n.id)
        .sort();

    expect(
      (await call("/notifications/read", { method: "POST", user: "alice", body: { ids: ["n1"] } }))
        .status,
    ).toBe(200);
    expect(await unread()).toEqual(["n2", "n3"]);

    for (const body of [{ ids: "n2" }, { ids: [] }, { all: false }, { all: "yes" }, "not json"]) {
      const res = await call("/notifications/read", { method: "POST", user: "alice", body });
      expect(res.status).toBe(422);
    }
    expect(await unread()).toEqual(["n2", "n3"]);

    // Older mobile builds send `{}` for mark-all.
    for (const body of [{}, { all: true }]) {
      const res = await call("/notifications/read", { method: "POST", user: "alice", body });
      expect(res.status).toBe(200);
    }
    expect(await unread()).toEqual([]);
  });
});
