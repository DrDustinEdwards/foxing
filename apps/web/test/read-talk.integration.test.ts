import { env } from "cloudflare:test";
import type { ClubLiveHub } from "@foxing/api";
import { postPhotos, readTalk, schema } from "@foxing/core";
import type { ChapterPage, ReadThreadPage, ReadThreadsPage } from "@foxing/types";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { ago, markChapter, seedPeople, seedRelease } from "./read-fixture";
import { callApi, fetchApi, testApi, db, json } from "./test-api";

let ids: string[];
const sent: { readId: string; message: unknown }[] = [];
const hub: ClubLiveHub = {
  async broadcast(readId, message) {
    sent.push({ readId, message });
  },
  async connect() {
    return new Response(null, { status: 101 });
  },
};
const api = testApi({ resolveHub: () => hub });
const call = (path: string, init: Parameters<typeof callApi>[2] = {}) => callApi(api, path, init);
const post = (user: string, path: string, body: unknown = {}, method = "POST") =>
  call(path, { method, user, body });

type Made = { post: { id: string } };
const thread = async () =>
  (
    await json<{ thread: { id: string } }>(
      await post("slow", "/reads/read/threads", { title: "Hello all", body: "First" }),
    )
  ).thread.id;
const threadPage = async (user: string, id: string) =>
  json<ReadThreadPage>(await call(`/threads/${id}`, { user }));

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
  it("takes a post sent again with the same id once", async () => {
    const [a] = [await readTalk.chapterThread(db(), "read", ids[0])];
    const send = (user: string) =>
      post(user, `/threads/${a!.id}/posts`, { id: "p-once", content: "Once" });
    expect((await send("reader")).status).toBe(201);
    const again = await send("reader");
    expect((await json<Made>(again)).post.id).toBe("p-once");
    expect(await db().select().from(schema.clubPosts)).toHaveLength(1);
    // Another person's id is not theirs to reuse.
    expect((await send("writer")).status).toBe(422);
  });

  it("takes one post from two sends of it at once", async () => {
    const thread = await readTalk.chapterThread(db(), "read", ids[0]);
    const send = () =>
      post("reader", `/threads/${thread!.id}/posts`, { id: "p-both", content: "Once" });
    const both = await Promise.all([send(), send()]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    expect(await db().select().from(schema.clubPosts)).toHaveLength(1);
  });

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
    expect((await post("slow", "/reactions", like, "PUT")).status).toBe(201);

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
    // Someone who left and kept their writing can still take a post of theirs down, and nobody else's.
    const kept = await json<Made>(
      await post("reader", `/threads/${thread.id}/posts`, { content: "Mine" }),
    );
    await call("/reads/read/seats/me?keepWriting=1", { method: "DELETE", user: "reader" });
    const [first] = await db()
      .select()
      .from(schema.clubPosts)
      .where(eq(schema.clubPosts.content, "First"));
    expect((await post("reader", `/posts/${first.id}`, {}, "DELETE")).status).toBe(404);
    expect((await post("reader", `/posts/${kept.post.id}`, {}, "DELETE")).status).toBe(200);
    expect((await post("reader", `/threads/${thread.id}`, {}, "DELETE")).status).toBe(404);
    expect((await post("slow", `/threads/${thread.id}`, {}, "DELETE")).status).toBe(200);
    expect((await call(`/threads/${thread.id}`, { user: "slow" })).status).toBe(404);
  });
});

describe("a chapter's group notes", () => {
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

describe("a post", () => {
  const react = (user: string, targetId: string, kind: string, method = "PUT") =>
    post(user, "/reactions", { targetType: "club_post", targetId, kind }, method);

  it("is its writer's to change while they may write, marked as edited, through the word filter", async () => {
    const id = await thread();
    const made = await json<Made>(
      await post("reader", `/threads/${id}/posts`, { content: "Teh end" }),
    );
    const edit = (user: string, body: object) =>
      post(user, `/posts/${made.post.id}`, body, "PATCH");
    expect((await edit("slow", { content: "Mine now" })).status).toBe(404);
    expect((await edit("reader", { content: "kys" })).status).toBe(422);
    const changed = await edit("reader", { content: "The end", hasSpoiler: true });
    expect(changed.status).toBe(200);
    expect((await threadPage("slow", id)).posts.at(-1)).toMatchObject({
      content: "The end",
      isEdited: true,
      hasSpoiler: true,
    });
    expect(sent.at(-1)!.message).toEqual({ t: "post", threadId: id, chapterId: null });
  });

  it("takes the five reactions from anyone who reads it, and a good point from the people leading", async () => {
    const id = await thread();
    const made = await json<Made>(
      await post("reader", `/threads/${id}/posts`, { content: "Well" }),
    );
    expect((await react("slow", made.post.id, "love")).status).toBe(201);
    expect((await react("writer", made.post.id, "love")).status).toBe(201);
    expect((await react("slow", made.post.id, "like")).status).toBe(201);
    expect((await react("slow", made.post.id, "party")).status).toBe(422);
    expect((await react("slow", made.post.id, "good_point")).status).toBe(403);
    expect((await react("co", made.post.id, "good_point")).status).toBe(201);
    expect((await react("stranger", made.post.id, "like")).status).toBe(404);
    const seen = (await threadPage("slow", id)).posts.at(-1)!;
    expect(seen).toMatchObject({ likeCount: 1, likedByMe: true });
    expect([...seen.reactions].sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
      { kind: "good_point", count: 1, mine: false },
      { kind: "like", count: 1, mine: true },
      { kind: "love", count: 2, mine: true },
    ]);
    await react("slow", made.post.id, "love", "DELETE");
    expect((await threadPage("slow", id)).posts.at(-1)!.reactions).toContainEqual({
      kind: "love",
      count: 1,
      mine: false,
    });
  });

  it("tells the people it names who can read it, and a leader's @club tells every seat", async () => {
    const id = await thread();
    await db().delete(schema.notifications);
    await post("reader", `/threads/${id}/posts`, {
      content: "@slow and @stranger and @reader, see @nobody. Also @club",
    });
    const told = async () =>
      (await db().select().from(schema.notifications)).map((n) => `${n.userId}:${n.type}`).sort();
    // Slow started the thread, so the reply notice is theirs already; a stranger has no seat; nobody is told twice.
    expect(await told()).toEqual(["slow:thread_reply"]);
    await db().delete(schema.notifications);
    await post("slow", `/threads/${id}/posts`, { content: "Thanks @reader" });
    expect(await told()).toEqual(["reader:mention"]);

    await db().delete(schema.notifications);
    await call("/blocks/co", { method: "POST", user: "muted" });
    await post("co", `/threads/${id}/posts`, { content: "@club we start Monday" });
    expect(await told()).toEqual(["reader:mention", "slow:thread_reply", "writer:mention"]);

    // In a chapter's thread only those the chapter's talk is open to.
    const chapter = await json<ChapterPage>(
      await call(`/reads/read/chapters/${ids[0]}`, { user: "reader" }),
    );
    await db().delete(schema.notifications);
    await post("writer", `/threads/${chapter.thread!.thread.id}/posts`, {
      content: "@club and @slow",
    });
    expect(await told()).toEqual(["co:mention", "reader:mention"]);
  });

  it("hides the posts of someone a reader blocked, and never from the people leading, who answer for them", async () => {
    const id = await thread();
    await post("reader", `/threads/${id}/posts`, { content: "Second" });
    for (const user of ["slow", "writer"]) await call("/blocks/reader", { method: "POST", user });
    const posts = async (user: string) => (await threadPage(user, id)).posts.map((p) => p.content);
    expect(await posts("slow")).toEqual(["First"]);
    expect(await posts("writer")).toEqual(["First", "Second"]);
  });

  it("marks a thread new for a seat until they open it", async () => {
    const id = await thread();
    const unread = async (user: string) =>
      (await json<ReadThreadsPage>(await call("/reads/read/threads", { user }))).threads[0].unread;
    // Only slow has written, and nothing of your own is new to you.
    expect(await unread("slow")).toBe(false);
    await db()
      .update(schema.clubMembers)
      .set({ joinedAt: ago(1) });
    expect(await unread("reader")).toBe(true);
    await threadPage("reader", id);
    expect(await unread("reader")).toBe(false);
    await post("writer", `/threads/${id}/posts`, { content: "One more" });
    expect(await unread("reader")).toBe(true);
    expect(await unread("slow")).toBe(true);
  });
});

describe("a post's picture", () => {
  // A tiny JPEG: start, an Exif part, a quantization part, start of scan, end.
  const jpeg = new Uint8Array([
    0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x03,
    0x01, 0xff, 0xda, 0x00, 0x02, 0x11, 0xff, 0xd9,
  ]);
  const send = (user: string, body: Uint8Array, length = String(body.length)) =>
    fetchApi(
      api,
      new Request("https://test.local/posts/photos", {
        method: "POST",
        headers: { "x-test-user": user, "content-length": length },
        body: new Blob([body as BlobPart]),
      }),
    );
  const sendJpeg = async (user: string) =>
    (await json<{ imageKey: string }>(await send(user, jpeg))).imageKey;

  it("is refused when it is not one, or is over the limit however the length was claimed", async () => {
    expect((await send("reader", new TextEncoder().encode("<html>"))).status).toBe(422);
    const big = new Uint8Array(postPhotos.PHOTO_MAX_BYTES + 1);
    big.set(jpeg);
    expect((await send("reader", big, "10")).status).toBe(413);
    expect((await send("reader", jpeg)).status).toBe(201);
  });

  it("is posted once, by whoever sent it, and shown without the camera's data to who may read the post", async () => {
    const id = await thread();
    const imageKey = await sendJpeg("reader");
    const add = (user: string, content: string) =>
      post(user, `/threads/${id}/posts`, { content, imageKey });
    expect((await add("slow", "Mine")).status).toBe(422);
    const made = await json<Made>(await add("reader", "My copy"));
    expect((await add("reader", "Again")).status).toBe(422);
    expect((await threadPage("slow", id)).posts.at(-1)).toMatchObject({
      content: "My copy",
      hasPhoto: true,
    });

    const photo = await call(`/posts/${made.post.id}/photo`, { user: "slow" });
    expect(photo.status).toBe(200);
    expect(photo.headers.get("content-type")).toBe("image/jpeg");
    const bytes = new Uint8Array(await photo.arrayBuffer());
    expect(bytes.length).toBe(jpeg.length - 10);
    expect(postPhotos.photoKind(bytes)).toBe("image/jpeg");
    expect((await call(`/posts/${made.post.id}/photo`, { user: "stranger" })).status).toBe(404);
  });

  it("goes to one post when two are sent at once with it", async () => {
    const id = await thread();
    const imageKey = await sendJpeg("reader");
    const add = () => post("reader", `/threads/${id}/posts`, { content: "Mine", imageKey });
    const sent = await Promise.all([add(), add()]);
    expect(sent.map((r) => r.status).sort()).toEqual([201, 422]);
  });

  it("carries what its poster says it shows, which the word filter reads and a report keeps", async () => {
    const id = await thread();
    const add = async (fields: { imageKey?: string; imageAlt?: string }) =>
      post("reader", `/threads/${id}/posts`, { content: "My copy", ...fields });
    const last = async () => (await threadPage("slow", id)).posts.at(-1);

    const made = await json<Made>(
      await add({ imageKey: await sendJpeg("reader"), imageAlt: "  A fox on the title page. " }),
    );
    expect(await last()).toMatchObject({ hasPhoto: true, imageAlt: "A fox on the title page." });
    const report = await call("/reports", {
      method: "POST",
      user: "slow",
      body: { targetType: "club_post", targetId: made.post.id, reason: "spam" },
    });
    expect(report.status).toBe(201);
    const [kept] = await db().select().from(schema.reports);
    expect(kept.reportedText).toBe("My copy\n\nThe picture: A fox on the title page.");

    // Left empty, or sent with no picture to describe, there is none.
    await add({ imageKey: await sendJpeg("reader"), imageAlt: " " });
    expect(await last()).toMatchObject({ hasPhoto: true, imageAlt: null });
    await add({ imageAlt: "Nothing here" });
    expect(await last()).toMatchObject({ hasPhoto: false, imageAlt: null });
    const imageKey = await sendJpeg("reader");
    expect((await add({ imageKey, imageAlt: "kys" })).status).toBe(422);
  });

  it("goes once it is a day old if nobody posted it", async () => {
    // The tests before this one left their photos in the bucket.
    const nextDay = Date.now() + 25 * 3_600_000;
    await postPhotos.sweepPostPhotos(db(), env.MEDIA, nextDay);
    const [posted, spare] = [await sendJpeg("reader"), await sendJpeg("slow")];
    await post("reader", `/threads/${await thread()}/posts`, { content: "x", imageKey: posted });
    expect(await postPhotos.sweepPostPhotos(db(), env.MEDIA)).toBe(0);
    expect(await postPhotos.sweepPostPhotos(db(), env.MEDIA, nextDay)).toBe(1);
    expect(await env.MEDIA.head(spare)).toBeNull();
    expect(await env.MEDIA.head(posted)).not.toBeNull();
  });
});
