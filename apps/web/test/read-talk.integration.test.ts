import { env } from "cloudflare:test";
import type { ClubLiveHub } from "@foxing/api";
import { createDb, readTalk, schema } from "@foxing/core";
import type { ChapterPage, ReadThreadPage, ReadThreadsPage } from "@foxing/types";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { ago, markChapter, seedPeople, seedRelease } from "./read-fixture";
import { callApi, testApi } from "./test-api";

const db = () => createDb(env.DB);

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

/** Chapter 1 open, chapter 2 opens tomorrow. Reader has finished chapter 1; slow has not; a leader muted "muted" until tomorrow. */
beforeEach(async () => {
  sent.length = 0;
  await seedPeople(["writer", "co", "reader", "slow", "muted", "stranger"]);
  ids = await seedRelease([
    { userId: "reader" },
    { userId: "slow" },
    { userId: "muted", mutedUntil: ago(-24) },
  ]);
  await markChapter("reader", ids[0]);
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
    // Nor on the old club page, which the phone still reads.
    const old = await json<{ threads: unknown[] }>(await call("/clubs/read", { user: "slow" }));
    expect(old.threads).toEqual([]);

    // A chapter that has not opened has a thread nobody but the leaders can reach.
    const later = await readTalk.chapterThread(db(), "read", ids[1]);
    expect((await call(`/threads/${later!.id}`, { user: "reader" })).status).toBe(404);
    expect((await call(`/threads/${later!.id}`, { user: "co" })).status).toBe(200);
  });

  it("takes a leader's questions for a chapter into that chapter's thread, where the lock keeps them", async () => {
    // Chapter 2 has not opened: the leader prepares it, and nobody else can read or add to it.
    const asked = await post("writer", `/reads/read/chapters/${ids[1]}/posts`, {
      content: "1. Why does she leave?",
    });
    expect(asked.status).toBe(201);
    const { threadId } = await json<{ threadId: string }>(asked);
    expect((await readTalk.chapterThread(db(), "read", ids[1]))!.id).toBe(threadId);
    expect((await call(`/threads/${threadId}`, { user: "reader" })).status).toBe(404);
    expect(
      (await post("reader", `/reads/read/chapters/${ids[1]}/posts`, { content: "Me" })).status,
    ).toBe(404);
    const general = await json<ReadThreadsPage>(
      await call("/reads/read/threads", { user: "slow" }),
    );
    expect(general.threads).toEqual([]);

    // An open chapter: whoever finished it may post there this way too; who has not, may not.
    expect(
      (await post("reader", `/reads/read/chapters/${ids[0]}/posts`, { content: "Yes" })).status,
    ).toBe(201);
    expect(
      (await post("slow", `/reads/read/chapters/${ids[0]}/posts`, { content: "No" })).status,
    ).toBe(404);
    expect(
      (await post("writer", "/reads/read/chapters/no-such-chapter/posts", { content: "x" })).status,
    ).toBe(404);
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
    // Whoever started the thread is told of the answer.
    const replies = (await db().select().from(schema.notifications)).filter(
      (n) => n.type === "thread_reply",
    );
    expect(replies.map((n) => n.userId)).toEqual(["slow"]);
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

describe("a chapter's page", () => {
  const page = async (user: string, chapter: string, read = "read") =>
    call(`/reads/${read}/chapters/${chapter}`, { user });

  it("gives each seat what the gate answers: all of it once finished, guidance before, nothing of a chapter not open", async () => {
    const note = (user: string, id: string, body: string) =>
      post(user, "/annotations", {
        id,
        bookId: "rel",
        chapterId: ids[0],
        type: "note",
        body,
        visibility: "read",
        readId: "read",
      });
    expect((await note("writer", "n-lead", "Mind the lamp")).status).toBe(201);
    expect((await note("reader", "n-group", "The lamp again")).status).toBe(201);

    const done = await json<ChapterPage>(await page("reader", ids[0]));
    expect(done).toMatchObject({
      read: { id: "read", title: "A read", book: { id: "rel" }, bookKind: "release" },
      chapter: { chapterId: ids[0], isOpen: true, gate: { group: true, write: true } },
      previousChapterId: null,
      nextChapterId: ids[1],
      intro: "Watch the door.",
      groupNotes: { nextCursor: null },
      thread: { thread: { chapterId: ids[0], author: null }, canWrite: true, posts: [] },
    });
    // The group's notes are the chapter's talk in book order, so the reader's own shared note keeps its place among them.
    expect(done.mine.map((n) => n.id)).toEqual(["n-group"]);
    expect(done.groupNotes!.notes.map((n) => n.id)).toEqual(["n-group"]);
    expect(done.leaderNotes!.map((n) => n.id)).toEqual(["n-lead"]);

    // Slow has not finished: the intro and the leader's note, and the group's talk held back as null.
    const before = await json<ChapterPage>(await page("slow", ids[0]));
    expect(before.intro).toBe("Watch the door.");
    expect(before.leaderNotes!.map((n) => n.id)).toEqual(["n-lead"]);
    expect([before.groupNotes, before.thread]).toEqual([null, null]);
    // Asking to see it without finishing opens the same talk, and names the same one thread.
    expect((await post("slow", `/reads/read/chapters/${ids[1]}/reveal`)).status).toBe(403);
    expect((await post("stranger", `/reads/read/chapters/${ids[0]}/reveal`)).status).toBe(404);
    const shown = await post("slow", `/reads/read/chapters/${ids[0]}/reveal`);
    expect(await json(shown)).toMatchObject({
      chapter: { chapterId: ids[0], finishedAt: null, gate: { group: true } },
    });
    const revealed = await json<ChapterPage>(await page("slow", ids[0]));
    expect(revealed.groupNotes!.notes.map((n) => n.id)).toEqual(["n-group"]);
    expect(revealed.thread!.thread.id).toBe(done.thread!.thread.id);

    // Tomorrow's chapter: its title and date, and nothing else, not even its intro.
    const closed = await json<ChapterPage>(await page("reader", ids[1]));
    expect(closed).toMatchObject({
      chapter: { chapterId: ids[1], isOpen: false },
      previousChapterId: ids[0],
      nextChapterId: ids[2],
      intro: null,
      leaderNotes: null,
      groupNotes: null,
      thread: null,
    });
  });

  it("is not there without a seat, for a chapter of another book, or signed out", async () => {
    expect((await page("stranger", ids[0])).status).toBe(404);
    expect((await page("reader", "no-such-chapter")).status).toBe(404);
    expect((await page("reader", ids[0], "no-such-read")).status).toBe(404);
    expect((await call(`/reads/read/chapters/${ids[0]}`)).status).toBe(401);
  });
});
