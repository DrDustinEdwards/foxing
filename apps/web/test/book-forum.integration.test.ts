import type * as W from "@foxing/types";
import { deleteAccount, exportAccount, schema, views } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { api, post, seedChapters } from "./reads-seed";
import { seedUser, db, noMoney, wipe } from "./test-api";

const forum = (user: string, q = "") => api<W.BookForumPage>(`/books/book/forum${q}`, { user });
const chapter = (user: string, n: number) =>
  api<W.ReadThreadPage>(`/books/book/forum/chapters/book-${n}`, { user });

/** The reader has got to chapter `n` of the book. */
async function reach(userId: string, n: number) {
  const [trip] = await db()
    .insert(schema.readThroughs)
    .values({ userId, bookId: "book", startedAt: new Date() })
    .returning({ id: schema.readThroughs.id });
  await db()
    .insert(schema.readerChapters)
    .values({
      readThroughId: trip.id,
      chapterId: `book-${n}`,
      userId,
      bookId: "book",
      reachedAt: new Date(),
      source: "position",
    });
}

/** The forum's id, and a general thread "ann" started in it. */
async function translationThread(more: { hasSpoilers?: boolean } = {}) {
  const id = (await forum("ann")).body.forum.id;
  const made = await post<{ thread: W.ReadThreadItem }>(`/reads/${id}/threads`, "ann", {
    title: "Which translation?",
    body: "I have the Garnett.",
    ...more,
  });
  return { id, made };
}

// "admin" is admin@example.com, the suite's ADMIN_EMAIL: Foxing's own account, which every forum row belongs to.
beforeEach(async () => {
  await wipe();
  for (const id of ["admin", "ann", "bob"]) await seedUser(id);
  await seedChapters("book", 3);
});

describe("a book's forum", () => {
  it("is one for a book, made on first need, open to any signed-in reader and never a read or a club", async () => {
    expect((await api("/books/book/forum")).status).toBe(401);
    const first = await forum("ann");
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      canWrite: true,
      threads: [],
      forum: { bookSlug: "book-book" },
    });
    expect((await forum("bob")).body.forum.id).toBe(first.body.forum.id);
    expect(await db().select().from(schema.clubs)).toHaveLength(1);
    expect(await db().select().from(schema.clubMembers)).toHaveLength(0);

    const id = first.body.forum.id;
    expect((await api<W.ReadsPage>("/reads")).body.reads).toEqual([]);
    expect((await api<{ clubs: unknown[] }>("/clubs")).body.clubs).toEqual([]);
    expect((await api(`/reads/${id}`, { user: "ann" })).status).toBe(404);
    expect((await api(`/clubs/${id}`, { user: "ann" })).status).toBe(404);
    expect(await views.pageKind(db(), id, "ann")).toBeNull();
    expect((await post(`/reads/${id}/join`, "ann")).status).toBe(404);
    expect(await db().select().from(schema.clubMembers)).toHaveLength(0);
    // Nobody leads it: no announcement, no poll, no pin.
    expect(
      (await post(`/reads/${id}/threads`, "ann", { title: "News", type: "announcement" })).status,
    ).toBe(403);
    expect(
      (
        await post(`/reads/${id}/polls`, "ann", {
          title: "Next",
          options: [
            { id: "a", label: "A" },
            { id: "b", label: "B" },
          ],
        })
      ).status,
    ).toBe(403);
  });

  it("outlives the account it hangs on: the next admin takes it, and the only admin cannot be deleted", async () => {
    const { id, made } = await translationThread();
    expect((await exportAccount(db(), "admin")).clubs).toEqual([]);

    // DELETE /account refuses before anything is ended or deleted.
    expect(await api("/account", { method: "DELETE", user: "admin" })).toMatchObject({
      status: 409,
      body: { code: "conflict" },
    });
    const admins = ["admin@example.com", "bob@example.com"];
    await deleteAccount(db(), "admin", {}, noMoney(), admins);
    expect(await db().select().from(schema.user).where(eq(schema.user.id, "admin"))).toEqual([]);
    expect(await db().select().from(schema.clubs)).toMatchObject([{ id, creatorId: "bob" }]);
    const page = await api<W.ReadThreadPage>(`/threads/${made.body.thread.id}`, { user: "ann" });
    expect(page.body.posts.map((p) => p.content)).toEqual(["I have the Garnett."]);
  });

  it("carries general threads anyone may start, answer, search and report, with blocks kept", async () => {
    const { id, made } = await translationThread({ hasSpoilers: true });
    expect(made.status).toBe(201);
    const threadId = made.body.thread.id;
    expect(
      (await post(`/threads/${threadId}/posts`, "bob", { content: "Maude here." })).status,
    ).toBe(201);
    const page = await api<W.ReadThreadPage>(`/threads/${threadId}`, { user: "bob" });
    expect(page.body.read).toMatchObject({ id, bookSlug: "book-book" });
    expect(page.body.posts.map((p) => p.content)).toEqual(["I have the Garnett.", "Maude here."]);
    // The tick on a new thread covers its opening post.
    expect(page.body.posts.map((p) => p.hasSpoiler)).toEqual([true, false]);
    expect((await forum("bob", "?q=garnett")).body.threads.map((t) => t.id)).toEqual([threadId]);
    expect((await forum("bob", "?q=nothing")).body.threads).toEqual([]);

    // Words only: anyone signed in writes here, and nothing looks at a picture before it shows.
    expect(
      (
        await post(`/threads/${threadId}/posts`, "bob", {
          content: "Look",
          imageKey: "post-photos/bob/x",
        })
      ).status,
    ).toBe(403);
    // The word filter stands here as everywhere.
    expect(await post(`/threads/${threadId}/posts`, "bob", { content: "kys" })).toMatchObject({
      status: 422,
      body: { code: "not_allowed" },
    });
    const report = await post("/reports", "bob", {
      targetType: "club_thread",
      targetId: threadId,
      reason: "spam",
    });
    expect(report.status).toBe(201);
    const [row] = await db().select().from(schema.reports);
    expect(row).toMatchObject({ clubId: id, reportedUserId: "ann", status: "open" });

    await api("/blocks/ann", { method: "POST", user: "bob" });
    expect((await forum("bob")).body.threads).toEqual([]);
    expect((await api(`/threads/${threadId}`, { user: "bob" })).status).toBe(404);
  });

  it("opens a chapter's talk only to a reader who has got that far", async () => {
    await reach("ann", 2);
    const page = (await forum("ann")).body;
    expect(page.chapters.map((c) => c.open)).toEqual([true, true, false]);
    expect((await forum("bob")).body.chapters.map((c) => c.open)).toEqual([false, false, false]);

    const two = await chapter("ann", 2);
    expect(two.status).toBe(200);
    expect(two.body).toMatchObject({
      canWrite: true,
      thread: { chapterId: "book-2", author: null },
    });
    const threadId = two.body.thread.id;
    expect((await chapter("ann", 2)).body.thread.id).toBe(threadId);
    expect((await post(`/threads/${threadId}/posts`, "ann", { content: "The duel!" })).status).toBe(
      201,
    );
    expect((await forum("ann")).body.chapters[1]).toMatchObject({ open: true, postCount: 1 });

    // Bob has not opened the book: the chapter's thread is not there to read, to answer or to count.
    expect((await chapter("bob", 2)).body.code).toBe("chapter_closed");
    expect((await api(`/threads/${threadId}`, { user: "bob" })).status).toBe(404);
    expect(
      (await post(`/threads/${threadId}/posts`, "bob", { content: "What duel?" })).status,
    ).toBe(404);
    expect((await forum("bob")).body.chapters[1]).toMatchObject({ open: false, postCount: 0 });
    expect((await chapter("ann", 3)).body.code).toBe("chapter_closed");
    // A chapter's thread is not among the general ones.
    expect((await forum("ann")).body.threads).toEqual([]);

    // A book marked finished on the shelf opens every chapter.
    await db()
      .insert(schema.userBooks)
      .values({ userId: "bob", bookId: "book", status: "finished" });
    expect((await forum("bob")).body.chapters.map((c) => c.open)).toEqual([true, true, true]);
    expect((await chapter("bob", 3)).status).toBe(200);
  });

  it("has none for a reader's own upload", async () => {
    await db()
      .update(schema.books)
      .set({ sourceType: "upload" })
      .where(eq(schema.books.id, "book"));
    expect((await forum("ann")).status).toBe(404);
  });
});
