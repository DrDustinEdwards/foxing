import { env } from "cloudflare:test";
import { createDb, loadReaderAnnotations, schema } from "@foxing/core";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedBook, seedUser, testApi } from "./test-api";

const call = (path: string, req?: Parameters<typeof callApi>[2]) =>
  callApi(testApi({ checkAdminAccess: async () => true }), path, req);
const db = () => createDb(env.DB);
const block = (user: string, id: string) => call(`/blocks/${id}`, { method: "POST", user });
const report = (user: string, body: unknown) => call("/reports", { method: "POST", user, body });

async function posts(user: string) {
  const res = await call("/threads/t1", { user });
  return ((await res.json()) as { posts: { id: string }[] }).posts.map((p) => p.id);
}

async function annotation(id: string, userId: string, fields: Record<string, unknown> = {}) {
  await db()
    .insert(schema.annotations)
    .values({ id, userId, bookId: "b1", type: "highlight", visibility: "public", ...fields });
}

describe("blocks and reports", () => {
  beforeEach(async () => {
    const d = db();
    for (const t of [
      schema.reports,
      schema.blocks,
      schema.adminAuditLog,
      schema.annotations,
      schema.diaryEntries,
      schema.readingLists,
      schema.closeFriends,
      schema.follows,
      schema.clubPosts,
      schema.clubThreads,
      schema.clubMembers,
      schema.clubs,
      schema.books,
      schema.profiles,
      schema.user,
    ]) {
      await d.delete(t);
    }
    for (const id of ["ana", "bob", "cy"]) await seedUser(id);
    await seedBook("b1");
    await d
      .insert(schema.clubs)
      .values({ id: "c1", name: "C", creatorId: "ana", currentBookId: "b1" });
    for (const userId of ["ana", "bob", "cy"])
      await d.insert(schema.clubMembers).values({ clubId: "c1", userId });
    await d.insert(schema.clubThreads).values([
      { id: "t1", clubId: "c1", authorId: "ana", title: "Ana's" },
      { id: "t2", clubId: "c1", authorId: "bob", title: "Bob's" },
    ]);
    await d.insert(schema.clubPosts).values([
      { id: "p1", threadId: "t1", authorId: "ana", content: "from ana" },
      { id: "p2", threadId: "t1", authorId: "bob", content: "from bob" },
    ]);
  });

  it("hides a blocked person's posts and threads from the blocker only, until unblocked", async () => {
    expect((await block("ana", "bob")).status).toBe(201);

    expect(await posts("ana")).toEqual(["p1"]);
    expect(await posts("bob")).toEqual(["p1", "p2"]);
    expect(await posts("cy")).toEqual(["p1", "p2"]);

    expect((await call("/threads/t2", { user: "ana" })).status).toBe(404);
    expect((await call("/threads/t2", { user: "cy" })).status).toBe(200);
    const club = (await (await call("/clubs/c1", { user: "ana" })).json()) as {
      threads: { id: string }[];
    };
    expect(club.threads.map((t) => t.id)).toEqual(["t1"]);

    await call("/blocks/bob", { method: "DELETE", user: "ana" });
    expect(await posts("ana")).toEqual(["p1", "p2"]);
  });

  it("hides a blocked person's notes in a book: public, club and replies", async () => {
    await annotation("a-public", "bob");
    await annotation("a-club", "bob", { visibility: "club" });
    await annotation("a-reply", "bob", { type: "comment", visibility: "club", clubId: "c1" });
    await annotation("a-cy", "cy");
    const seen = async (viewer: string) => {
      const r = await loadReaderAnnotations(db(), viewer, "b1");
      return [...r.others, ...r.comments].map((a) => a.id).sort();
    };
    expect(await seen("ana")).toEqual(["a-club", "a-cy", "a-public", "a-reply"]);
    await block("ana", "bob");
    expect(await seen("ana")).toEqual(["a-cy"]);
    expect(await seen("cy")).toEqual(["a-club", "a-public", "a-reply"]);
  });

  it("ends follows and close friends both ways, refuses new ones, and hides the profile", async () => {
    await call("/follows/bob", { method: "PUT", user: "ana" });
    await call("/follows/ana", { method: "PUT", user: "bob" });
    await call("/close-friends/bob", { method: "PUT", user: "ana" });
    await block("ana", "bob");

    expect(await db().select().from(schema.follows)).toEqual([]);
    expect(await db().select().from(schema.closeFriends)).toEqual([]);
    expect((await call("/follows/ana", { method: "PUT", user: "bob" })).status).toBe(404);
    expect((await call("/close-friends/ana", { method: "PUT", user: "bob" })).status).toBe(404);
    expect((await call("/u/bob", { user: "ana" })).status).toBe(404);
    expect((await call("/u/bob", { user: "cy" })).status).toBe(200);
  });

  it("keeps one row per pair, refuses blocking yourself or nobody, and lists only your own", async () => {
    await block("ana", "bob");
    expect((await block("ana", "bob")).status).toBe(201);
    expect(await db().select().from(schema.blocks)).toHaveLength(1);
    expect((await block("ana", "ana")).status).toBe(422);
    expect((await block("ana", "nobody")).status).toBe(404);
    expect((await call("/blocks/bob", { method: "POST" })).status).toBe(401);

    const list = async (user: string) =>
      ((await (await call("/blocks", { user })).json()) as { blocked: { id: string }[] }).blocked;
    expect((await list("ana")).map((p) => p.id)).toEqual(["bob"]);
    expect(await list("bob")).toEqual([]);
  });

  it("records a report with the author it names, and checks what it is given", async () => {
    const good = { targetType: "club_post", targetId: "p2", reason: "spam", note: "again" };
    expect((await report("ana", good)).status).toBe(201);
    expect(await db().select().from(schema.reports)).toMatchObject([
      { reporterId: "ana", reportedUserId: "bob", targetId: "p2", status: "open", note: "again" },
    ]);

    await annotation("a-private", "bob", { visibility: "private" });
    expect((await report("ana", { ...good, reason: "dull" })).status).toBe(422);
    expect((await report("ana", { ...good, targetType: "book" })).status).toBe(422);
    expect((await report("ana", { ...good, note: "x".repeat(501) })).status).toBe(422);
    expect((await report("ana", { ...good, targetId: "none" })).status).toBe(404);
    expect(
      (await report("ana", { ...good, targetType: "annotation", targetId: "a-private" })).status,
    ).toBe(404);
    expect((await report("bob", good)).status).toBe(422);
    expect(await db().select().from(schema.reports)).toHaveLength(1);
  });

  it("shows open reports to an admin only, who closes each once", async () => {
    await report("cy", { targetType: "club_post", targetId: "p2", reason: "hate" });
    await seedUser("admin");
    expect((await call("/admin/reports", { user: "cy" })).status).toBe(403);

    const open = async () =>
      (
        (await (await call("/admin/reports", { user: "admin" })).json()) as {
          items: { id: string; content: string; reported: string; reporter: string }[];
        }
      ).items;
    const [item] = await open();
    expect(item).toMatchObject({ content: "from bob", reported: "bob", reporter: "cy" });

    const close = () =>
      call(`/admin/reports/${item.id}`, {
        method: "POST",
        user: "admin",
        body: { status: "actioned" },
      });
    expect((await close()).status).toBe(200);
    expect((await close()).status).toBe(404);
    expect(await open()).toEqual([]);
    const [row] = await db().select().from(schema.reports);
    expect(row.status).toBe("actioned");
    expect(row.handledAt).toBeInstanceOf(Date);
  });

  it("takes reports on a shared review and a public list, never a private one", async () => {
    const d = db();
    await d.insert(schema.diaryEntries).values([
      {
        id: "d-public",
        userId: "bob",
        bookId: "b1",
        review: "Loved it",
        visibility: "public",
        logDate: new Date(),
      },
      {
        id: "d-private",
        userId: "bob",
        bookId: "b1",
        review: "Mine",
        visibility: "private",
        logDate: new Date(),
      },
    ]);
    await d.insert(schema.readingLists).values([
      { id: "l-public", userId: "bob", title: "Sea books", isPublic: true },
      { id: "l-private", userId: "bob", title: "Later", isPublic: false },
    ]);
    const on = (targetType: string, targetId: string) =>
      report("ana", { targetType, targetId, reason: "spam" });

    expect((await on("book_review", "d-public")).status).toBe(201);
    expect((await on("reader_list", "l-public")).status).toBe(201);
    expect((await on("book_review", "d-private")).status).toBe(404);
    await d.insert(schema.diaryEntries).values({
      id: "d-rating",
      userId: "bob",
      bookId: "b1",
      ratingHalf: 8,
      visibility: "public",
      logDate: new Date(),
    });
    expect((await on("book_review", "d-rating")).status).toBe(404);
    expect((await on("reader_list", "l-private")).status).toBe(404);

    await seedUser("admin");
    const { items } = (await (await call("/admin/reports", { user: "admin" })).json()) as {
      items: { content: string; reported: string }[];
    };
    expect(items.map((r) => r.content)).toEqual(["Loved it", "Sea books"]);
  });

  it("refuses shared writing with a blocked word and says why; private writing is not checked", async () => {
    const send = (path: string, body: unknown, method = "POST") =>
      call(path, { method, user: "bob", body });
    const note = (visibility: string) =>
      send("/annotations", { bookId: "b1", type: "note", body: "kys", visibility });

    const refused = await send("/threads/t1/posts", { content: "Just KYS." });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({
      code: "not_allowed",
      detail: expect.stringContaining("terms#what-is-not-allowed"),
    });
    expect((await send("/threads/t1/posts", { content: "The keys to chapter 3" })).status).toBe(
      201,
    );
    expect((await send("/clubs/c1/threads", { title: "kys" })).status).toBe(422);
    expect((await send("/me", { bio: "kys" }, "PATCH")).status).toBe(422);
    expect((await send("/lists", { title: "kys", isPublic: true })).status).toBe(422);
    expect((await send("/lists", { title: "kys" })).status).toBe(201);
    expect(
      (await send("/diary", { bookId: "b1", review: "kys", visibility: "public" })).status,
    ).toBe(422);

    // A read, its chapter intros and a book a leader lists are written for others.
    expect((await send("/reads", { title: "kys", timezone: "UTC" })).status).toBe(422);
    const made = await send("/reads", { title: "Slow Emma", timezone: "UTC" });
    const { read } = (await made.json()) as { read: { id: string } };
    expect((await send(`/reads/${read.id}`, { about: "kys" }, "PATCH")).status).toBe(422);
    const listing = { title: "Emma", author: "Jane Austen", chapters: [{ title: "kys" }] };
    expect((await send("/listings", listing)).status).toBe(422);

    expect((await note("public")).status).toBe(422);
    const mine = await note("private");
    expect(mine.status).toBe(201);
    const { annotation: saved } = (await mine.json()) as { annotation: { id: string } };
    expect((await send(`/annotations/${saved.id}`, { visibility: "public" }, "PATCH")).status).toBe(
      422,
    );
    expect(
      (await send(`/annotations/${saved.id}`, { body: "Better", visibility: "public" }, "PATCH"))
        .status,
    ).toBe(200);
  });

  it("checks genres and public shelves, club comments whatever their visibility, and leaves old text alone on other edits", async () => {
    const send = (path: string, body: unknown, method = "POST") =>
      call(path, { method, user: "bob", body });
    expect((await send("/me", { favoriteGenres: ["kys"] }, "PATCH")).status).toBe(422);
    expect((await send("/shelves", { name: "kys", isPublic: true })).status).toBe(422);
    expect((await send("/shelves", { name: "kys" })).status).toBe(201);

    await annotation("c-bob", "bob", {
      type: "comment",
      clubId: "c1",
      visibility: "club",
      body: "Hi",
    });
    const hide = { visibility: "private", body: "kys" };
    expect((await send("/annotations/c-bob", hide, "PATCH")).status).toBe(422);
    await call("/sync", {
      method: "POST",
      user: "bob",
      body: {
        ops: [
          {
            id: "c-bob",
            resource: "annotation",
            verb: "update",
            clientTs: Date.now() + 1000,
            payload: hide,
          },
        ],
      },
    });
    const [comment] = await db().select().from(schema.annotations);
    expect(comment).toMatchObject({ body: "Hi", visibility: "club" });

    await annotation("a-old", "bob", { body: "kys" });
    expect((await send("/annotations/a-old", { isPinned: true }, "PATCH")).status).toBe(200);
  });

  it("keeps a queued note private instead of dropping it when the filter refuses it", async () => {
    const op = (id: string, verb: string, payload: unknown) => ({
      id,
      resource: "annotation",
      verb,
      clientTs: Date.now(),
      payload,
    });
    await call("/sync", {
      method: "POST",
      user: "bob",
      body: {
        ops: [
          op("s1", "create", { bookId: "b1", type: "note", body: "kys", visibility: "public" }),
          op("s2", "create", { bookId: "b1", type: "note", body: "Fine", visibility: "public" }),
        ],
      },
    });
    const rows = async () =>
      (await db().select().from(schema.annotations).orderBy(schema.annotations.id)).map((r) => [
        r.id,
        r.body,
        r.visibility,
      ]);
    expect(await rows()).toEqual([
      ["s1", "kys", "private"],
      ["s2", "Fine", "public"],
    ]);

    const later = (id: string, payload: unknown) => ({
      ...op(id, "update", payload),
      clientTs: Date.now() + 1000,
    });
    await call("/sync", {
      method: "POST",
      user: "bob",
      body: { ops: [later("s1", { visibility: "public" }), later("s2", { body: "kys" })] },
    });
    expect(await rows()).toEqual([
      ["s1", "kys", "private"],
      ["s2", "kys", "private"],
    ]);
  });
});
