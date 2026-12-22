import { env } from "cloudflare:test";
import type { ClubLiveHub } from "@foxing/api";
import { createDb, readTalk, schema } from "@foxing/core";
import type { ReadThreadPage, ReadThreadsPage } from "@foxing/types";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedBook, seedUser, testApi } from "./test-api";

const db = () => createDb(env.DB);
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);

let ids: string[];
const sent: { readId: string; message: unknown }[] = [];
const hub: ClubLiveHub = {
  async broadcast(readId, message) {
    sent.push({ readId, message });
  },
  async connect() {
    return new Response(null, { status: 101 });
  },
  async disconnect() {},
};
const api = testApi({ resolveHub: () => hub });
const call = (path: string, init: Parameters<typeof callApi>[2] = {}) => callApi(api, path, init);
const json = async <T>(res: Response) => (await res.json()) as T;
const post = (user: string, path: string, body: unknown = {}, method = "POST") =>
  call(path, { method, user, body });

async function finish(userId: string, chapterId: string) {
  const [trip] = await db()
    .insert(schema.readThroughs)
    .values({ userId, bookId: "rel", startedAt: ago(30) })
    .returning({ id: schema.readThroughs.id });
  await db()
    .insert(schema.readerChapters)
    .values({
      readThroughId: trip.id,
      chapterId,
      userId,
      bookId: "rel",
      reachedAt: ago(20),
      finishedAt: ago(10),
      source: "done",
    });
}

/** A published read of a two-chapter release: chapter 1 open, chapter 2 opens tomorrow. Reader has finished chapter 1; slow has not. */
beforeEach(async () => {
  const d = db();
  sent.length = 0;
  await d.delete(schema.clubs);
  await d.delete(schema.books);
  await d.delete(schema.profiles);
  await d.delete(schema.user);
  for (const id of ["writer", "co", "reader", "slow", "muted", "stranger"]) await seedUser(id);
  await seedBook("rel", { slug: "r_rel", sourceType: "release", addedBy: "writer" });
  const chapters = await d
    .insert(schema.bookChapters)
    .values(
      [0, 1].map((i) => ({
        bookId: "rel",
        position: i,
        title: `Chapter ${i + 1}`,
        href: `c${i}.xhtml`,
        spans: [{ href: `c${i}.xhtml`, from: 0, to: 1, weight: 100 }],
      })),
    )
    .returning({ id: schema.bookChapters.id });
  ids = chapters.map((c) => c.id);
  await d.insert(schema.clubs).values({
    id: "read",
    name: "A read",
    creatorId: "writer",
    currentBookId: "rel",
    publishedAt: ago(48),
  });
  await d.insert(schema.readChapters).values([
    { clubId: "read", chapterId: ids[0], position: 0, opensAt: ago(24) },
    { clubId: "read", chapterId: ids[1], position: 1, opensAt: ago(-24) },
  ]);
  await d.insert(schema.clubMembers).values([
    { clubId: "read", userId: "writer", role: "owner" },
    { clubId: "read", userId: "co", role: "moderator" },
    { clubId: "read", userId: "reader" },
    { clubId: "read", userId: "slow" },
    { clubId: "read", userId: "muted", mutedUntil: ago(-24) },
  ]);
  await finish("reader", ids[0]);
});

describe("a chapter's thread", () => {
  it("is one thread a chapter, made on first need, and open only to who has finished the chapter", async () => {
    const [a, b] = await Promise.all([
      readTalk.chapterThread(db(), "read", ids[0]),
      readTalk.chapterThread(db(), "read", ids[0]),
    ]);
    expect(a!.id).toBe(b!.id);
    expect(await db().select().from(schema.clubThreads)).toHaveLength(1);
    expect(await readTalk.chapterThread(db(), "read", "no-such-chapter")).toBeNull();
    const [named] = await db()
      .select()
      .from(schema.readChapters)
      .where(eq(schema.readChapters.chapterId, ids[0]));
    expect(named.threadId).toBe(a!.id);

    const said = await post("reader", `/threads/${a!.id}/posts`, { content: "What an opening" });
    expect(said.status).toBe(201);
    expect(sent.at(-1)).toEqual({
      readId: "read",
      message: { t: "post", threadId: a!.id, chapterId: ids[0] },
    });
    // Slow has a seat but has not finished the chapter: the thread is not there for them, to read or to write.
    expect((await call(`/threads/${a!.id}`, { user: "slow" })).status).toBe(404);
    expect((await post("slow", `/threads/${a!.id}/posts`, { content: "Me too" })).status).toBe(404);
    expect((await call(`/threads/${a!.id}`, { user: "stranger" })).status).toBe(404);
    expect((await call(`/threads/${a!.id}`)).status).toBe(401);

    const page = await json<ReadThreadPage>(await call(`/threads/${a!.id}`, { user: "reader" }));
    expect(page).toMatchObject({
      read: { id: "read", title: "A read" },
      thread: { title: "Chapter 1", chapterId: ids[0], author: null, postCount: 1 },
      canWrite: true,
      posts: [{ content: "What an opening", author: { username: "reader" }, likeCount: 0 }],
      nextCursor: null,
    });

    // It is never removed, by anyone; and it is not listed with the general threads.
    expect((await post("writer", `/threads/${a!.id}`, {}, "DELETE")).status).toBe(403);
    const general = await json<ReadThreadsPage>(
      await call("/reads/read/threads", { user: "reader" }),
    );
    expect(general.threads).toEqual([]);

    // A chapter that has not opened has a thread nobody but the leaders can reach.
    const later = await readTalk.chapterThread(db(), "read", ids[1]);
    expect((await call(`/threads/${later!.id}`, { user: "reader" })).status).toBe(404);
    expect((await call(`/threads/${later!.id}`, { user: "co" })).status).toBe(200);
  });
});

describe("general threads", () => {
  it("are any seat's to read and write, a leader's to announce, pin and take down, and nobody else's", async () => {
    const made = await post("slow", "/reads/read/threads", { title: "Hello all", body: "First" });
    expect(made.status).toBe(201);
    const { thread } = await json<{ thread: { id: string; postCount: number } }>(made);
    expect(thread.postCount).toBe(1);
    expect(sent.at(-1)!.message).toEqual({ t: "thread", threadId: thread.id, chapterId: null });

    expect((await post("stranger", "/reads/read/threads", { title: "Let me in" })).status).toBe(
      404,
    );
    expect((await post("muted", "/reads/read/threads", { title: "Still here" })).status).toBe(403);
    expect((await call("/reads/read/threads", { user: "muted" })).status).toBe(200);
    expect((await call("/reads/read/threads", { user: "stranger" })).status).toBe(404);
    expect(
      (await post("slow", "/reads/read/threads", { title: "News", type: "announcement" })).status,
    ).toBe(403);
    expect((await post("slow", "/reads/read/threads", { title: "kys" })).status).toBe(422);
    const news = await post("co", "/reads/read/threads", { title: "News", type: "announcement" });
    expect(news.status).toBe(201);
    const told = await db().select().from(schema.notifications);
    expect(told.map((n) => n.userId).sort()).toEqual(["muted", "reader", "slow", "writer"]);

    const answer = await post("reader", `/threads/${thread.id}/posts`, { content: "Welcome" });
    const { post: reply } = await json<{ post: { id: string } }>(answer);
    const like = { targetType: "club_post", targetId: reply.id, kind: "like" };
    expect((await post("stranger", "/reactions", like, "PUT")).status).toBe(404);
    expect((await post("slow", "/reactions", like, "PUT")).status).toBeLessThan(300);

    expect((await post("slow", `/threads/${thread.id}/pin`, { on: true }, "PUT")).status).toBe(404);
    expect((await post("co", `/threads/${thread.id}/pin`, { on: true }, "PUT")).status).toBe(200);
    expect((await post("slow", `/posts/${reply.id}/pin`, { on: true }, "PUT")).status).toBe(404);
    expect((await post("writer", `/posts/${reply.id}/pin`, { on: true }, "PUT")).status).toBe(200);

    const list = await json<ReadThreadsPage>(await call("/reads/read/threads", { user: "reader" }));
    expect(list.threads.map((t) => [t.title, t.isPinned, t.type])).toEqual([
      ["Hello all", true, "discussion"],
      ["News", false, "announcement"],
    ]);
    const page = await json<ReadThreadPage>(await call(`/threads/${thread.id}`, { user: "slow" }));
    expect(page.posts.map((p) => [p.content, p.isPinned, p.likeCount, p.likedByMe])).toEqual([
      ["Welcome", true, 1, true],
      ["First", false, 0, false],
    ]);

    // Another seat cannot take a post down; its writer can, and a leader can with a reason.
    expect((await post("slow", `/posts/${reply.id}`, {}, "DELETE")).status).toBe(404);
    expect((await post("co", `/posts/${reply.id}`, { reason: "Off topic" }, "DELETE")).status).toBe(
      200,
    );
    const [gone] = await db()
      .select()
      .from(schema.clubPosts)
      .where(eq(schema.clubPosts.id, reply.id));
    expect([gone.isRemoved, gone.removedBy, gone.removedReason]).toEqual([true, "co", "Off topic"]);
    expect((await post("reader", `/threads/${thread.id}`, {}, "DELETE")).status).toBe(404);
    expect((await post("slow", `/threads/${thread.id}`, {}, "DELETE")).status).toBe(200);
    expect((await call(`/threads/${thread.id}`, { user: "slow" })).status).toBe(404);
  });

  it("hide a blocked person's threads and posts from the blocker only", async () => {
    const { thread } = await json<{ thread: { id: string } }>(
      await post("slow", "/reads/read/threads", { title: "From slow" }),
    );
    const mine = await json<{ thread: { id: string } }>(
      await post("reader", "/reads/read/threads", { title: "From reader" }),
    );
    await post("slow", `/threads/${mine.thread.id}/posts`, { content: "Slow says" });
    await post("co", `/threads/${mine.thread.id}/posts`, { content: "Co says" });
    await post("reader", "/blocks/slow");
    const list = await json<ReadThreadsPage>(await call("/reads/read/threads", { user: "reader" }));
    expect(list.threads.map((t) => t.title)).toEqual(["From reader"]);
    const page = await json<ReadThreadPage>(
      await call(`/threads/${mine.thread.id}`, { user: "reader" }),
    );
    expect(page.posts.map((p) => p.content)).toEqual(["Co says"]);
    expect((await call(`/threads/${thread.id}`, { user: "co" })).status).toBe(200);
  });
});

describe("a chapter's group notes, a page at a time", () => {
  it("are there once the chapter's talk is open to the reader, and not before", async () => {
    expect((await call(`/reads/read/chapters/${ids[0]}/notes`, { user: "reader" })).status).toBe(
      200,
    );
    expect((await call(`/reads/read/chapters/${ids[0]}/notes`, { user: "slow" })).status).toBe(404);
    expect((await call(`/reads/read/chapters/${ids[1]}/notes`, { user: "reader" })).status).toBe(
      404,
    );
    expect((await call(`/reads/read/chapters/${ids[0]}/notes`, { user: "stranger" })).status).toBe(
      404,
    );
  });
});
