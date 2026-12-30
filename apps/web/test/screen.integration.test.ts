import { env } from "cloudflare:test";
import { companion, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedBook, seedUser, testApi, db, json, wipe } from "./test-api";

// The model stands in as: hold whatever says SELL, fail on BREAK, clear the rest.
let asked = 0;
const screening: companion.StructuredCaller = async (args) => {
  asked += 1;
  const text = String(args.messages[0]?.content);
  if (text.includes("BREAK")) throw new Error("The model call did not finish (unavailable).");
  return {
    value: text.includes("SELL") ? { harm: "spam" } : { harm: "none" },
    usage: companion.emptyUsage(),
  };
};
const call = (path: string, req?: Parameters<typeof callApi>[2]) =>
  callApi(
    testApi({ checkAdminAccess: async () => true, resolveStructuredCaller: () => screening }),
    path,
    req,
  );
const post = (user: string, content: string) =>
  json<{ post: { id: string; held?: boolean } }>(
    call("/threads/t1/posts", { method: "POST", user, body: { content } }),
  );
const postsSeenBy = async (user: string) =>
  (await json<{ posts: { id: string; held?: boolean }[] }>(call("/threads/t1", { user }))).posts;
type Queue = { reports: { id: string; held?: boolean; reason: string; targetId: string }[] };
const heldReview = () =>
  json<{ entry: { id: string } }>(
    call("/diary", {
      method: "POST",
      user: "bob",
      body: { bookId: "b1", review: "SELL", visibility: "public" },
    }),
  );
/** The admin answers the one report in their queue. */
async function adminAnswers(status: "dismissed" | "actioned") {
  const { items } = await json<{ items: { id: string; held: number; targetType: string }[] }>(
    call("/admin/reports", { user: "admin" }),
  );
  await call(`/admin/reports/${items[0].id}`, { method: "POST", user: "admin", body: { status } });
  return items;
}
const leadersQueue = () => json<Queue>(call("/reads/c1/reports", { user: "ana" }));
const answer = (id: string, action: "remove" | "dismiss") =>
  call(`/reads/c1/reports/${id}`, { method: "POST", user: "ana", body: { action } });

describe("the screen on shared writing", () => {
  beforeEach(async () => {
    asked = 0;
    await wipe();
    const d = db();
    await seedBook("b1");
    for (const id of ["ana", "bob", "cy", "admin"])
      await seedUser(id, "free", { shareConsentAt: new Date() });
    // Ana leads the read; Cy started the one thread everyone writes in.
    const read = { id: "c1", name: "C", creatorId: "ana", currentBookId: "b1" };
    await d.insert(schema.clubs).values({ ...read, publishedAt: new Date() });
    await d.insert(schema.clubMembers).values(
      ["ana", "bob", "cy"].map((userId) => ({
        clubId: read.id,
        userId,
        role: userId === read.creatorId ? "owner" : "member",
      })),
    );
    await d
      .insert(schema.clubThreads)
      .values({ id: "t1", clubId: read.id, authorId: "cy", title: "Cy's" });
  });

  it("shows a clear post at once and tells nobody", async () => {
    const { post: made } = await post("bob", "I did not see that ending coming.");
    expect(made.held).toBeUndefined();
    expect(await postsSeenBy("cy")).toHaveLength(1);
    expect(await db().select().from(schema.reports)).toHaveLength(0);
  });

  it("asks a writer once before anything they share is read, and sends and saves nothing until they agree", async () => {
    await seedUser("dee");
    await db().insert(schema.clubMembers).values({ clubId: "c1", userId: "dee" });
    const write = (path: string, body: unknown) =>
      call(path, { method: "POST", user: "dee", body });
    const review = (visibility: string) =>
      write("/diary", { bookId: "b1", review: "I liked it.", visibility });
    const content = { content: "Hello, all." };
    for (const refused of [await write("/threads/t1/posts", content), await review("public")]) {
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ code: "share_consent" });
    }
    expect(asked).toBe(0);
    expect(await postsSeenBy("cy")).toEqual([]);
    // What stays with its writer is never read, so nothing is asked; nor is a rating without words.
    expect((await review("private")).status).toBe(201);
    expect(
      (await write("/diary", { bookId: "b1", ratingHalf: 8, visibility: "public" })).status,
    ).toBe(201);
    // A note shared from a phone's queue waits as private and says why.
    const queued = (id: string, visibility: string) =>
      json<{ results: { keptPrivate: string | null }[] }>(
        write("/sync", {
          ops: [
            {
              id,
              resource: "annotation",
              verb: "create",
              clientTs: Date.now(),
              payload: { type: "note", bookId: "b1", body: "A thought.", visibility },
            },
          ],
        }),
      );
    expect((await queued("n_shared", "friends")).results[0].keptPrivate).toBe("not_agreed");
    expect((await queued("n_own", "private")).results[0].keptPrivate).toBeNull();

    expect(asked).toBe(0);
    expect((await write("/me/share-consent", {})).status).toBe(200);
    expect((await write("/threads/t1/posts", content)).status).toBe(201);
    expect(asked).toBe(1);
    expect(await postsSeenBy("cy")).toHaveLength(1);
    // Sent again after the yes, the queued note is shared as it was meant to be.
    const again = await json<{ results: { status: string; keptPrivate: string | null }[] }>(
      write("/sync", {
        ops: [
          {
            id: "n_shared",
            resource: "annotation",
            verb: "update",
            clientTs: Date.now() + 1000,
            payload: { type: "note", bookId: "b1", body: "A thought.", visibility: "friends" },
          },
        ],
      }),
    );
    expect(again.results).toMatchObject([{ status: "applied", keptPrivate: null }]);
    const [note] = await db()
      .select()
      .from(schema.annotations)
      .where(eq(schema.annotations.id, "n_shared"));
    expect(note.visibility).toBe("friends");
  });

  it("holds a doubtful post for its writer alone, and a leader lets it through", async () => {
    const { post: made } = await post("bob", "SELL your books to me");
    expect(made.held).toBe(true);
    expect(await postsSeenBy("bob")).toMatchObject([{ id: made.id, held: true }]);
    expect(await postsSeenBy("cy")).toEqual([]);
    // Cy started the thread and is not told of a post they cannot see.
    expect(await db().select().from(schema.notifications)).toHaveLength(0);

    const { reports } = await leadersQueue();
    expect(reports).toMatchObject([{ targetId: made.id, held: true, reason: "spam" }]);
    // Nobody else can report what they cannot see.
    const reported = await call("/reports", {
      method: "POST",
      user: "cy",
      body: { targetType: "club_post", targetId: made.id, reason: "spam" },
    });
    expect(reported.status).toBe(404);

    expect((await answer(reports[0].id, "dismiss")).status).toBe(200);
    const seen = await postsSeenBy("cy");
    expect(seen).toMatchObject([{ id: made.id }]);
    expect(seen[0].held).toBeUndefined();
    expect((await leadersQueue()).reports).toEqual([]);
  });

  it("reads the words under a picture too, and shows them to the person answering", async () => {
    await env.MEDIA.put("post-photos/bob/one", "x");
    const { post: made } = await json<{ post: { id: string; held?: boolean } }>(
      call("/threads/t1/posts", {
        method: "POST",
        user: "bob",
        body: { content: "Look", imageKey: "post-photos/bob/one", imageAlt: "SELL cheap books" },
      }),
    );
    expect(made.held).toBe(true);
    const text = async () => (await db().select().from(schema.reports))[0].reportedText;
    expect(await text()).toBe("Look\n\nThe picture: SELL cheap books");
    await call(`/posts/${made.id}`, {
      method: "PATCH",
      user: "bob",
      body: { content: "Look here" },
    });
    expect(await text()).toBe("Look here\n\nThe picture: SELL cheap books");
  });

  it("takes a held post down when a leader says no", async () => {
    const { post: made } = await post("bob", "SELL SELL SELL");
    const { reports } = await leadersQueue();
    expect((await answer(reports[0].id, "remove")).status).toBe(200);
    expect(await postsSeenBy("bob")).toEqual([]);
    const [row] = await db()
      .select()
      .from(schema.clubPosts)
      .where(eq(schema.clubPosts.id, made.id));
    expect(row.isRemoved).toBe(true);
  });

  it("closes the question when the writer deletes what was held", async () => {
    const { post: made } = await post("bob", "SELL it all");
    expect((await leadersQueue()).reports).toHaveLength(1);
    const gone = await call(`/posts/${made.id}`, { method: "DELETE", user: "bob" });
    expect(gone.status).toBe(200);
    expect((await leadersQueue()).reports).toEqual([]);
  });

  it("lets the word filter alone decide when the call fails", async () => {
    const { post: made } = await post("bob", "BREAK the model, SELL nothing");
    expect(made.held).toBeUndefined();
    expect(await postsSeenBy("cy")).toHaveLength(1);
    // And what the word filter refuses never reaches the model.
    const before = asked;
    const refused = await call("/threads/t1/posts", {
      method: "POST",
      user: "bob",
      body: { content: "you are a nigger" },
    });
    expect(refused.status).toBe(422);
    expect(asked).toBe(before);
  });

  it("tells nobody of an answer in a thread they cannot open yet", async () => {
    await db().insert(schema.clubThreads).values({
      id: "t2",
      clubId: "c1",
      authorId: "bob",
      title: "Held",
      heldAt: new Date(),
    });
    const said = { method: "POST", user: "bob", body: { content: "Hello @cy" } };
    expect((await call("/threads/t2/posts", said)).status).toBe(201);
    expect(await db().select().from(schema.notifications)).toEqual([]);
    expect((await call("/threads/t1/posts", said)).status).toBe(201);
    expect(await db().select().from(schema.notifications)).toMatchObject([{ userId: "cy" }]);
  });

  it("leaves nothing of a person behind when they take what they wrote with them", async () => {
    const note = { bookId: "b1", clubId: "c1", type: "note", visibility: "club" } as const;
    await db()
      .insert(schema.annotations)
      .values([
        { ...note, id: "held", userId: "bob", body: "SELL", heldAt: new Date() },
        { ...note, id: "pinned", userId: "bob", body: "Mine", isPinned: true },
        { ...note, id: "other", userId: "cy", body: "Hers" },
      ]);
    await db().insert(schema.reports).values({
      reporterId: "bob",
      targetType: "annotation",
      targetId: "held",
      reason: "spam",
    });
    const left = await call("/reads/c1/seats/me?keepWriting=0", { method: "DELETE", user: "bob" });
    expect(left.status).toBe(200);
    const notes = await db().select().from(schema.annotations).orderBy(schema.annotations.id);
    const own = { visibility: "private", clubId: null, isPinned: false, heldAt: null };
    expect(notes).toMatchObject([
      { id: "held", ...own },
      { id: "other", visibility: "club", clubId: "c1" },
      { id: "pinned", ...own },
    ]);
    expect(await db().select().from(schema.reports)).toMatchObject([{ status: "dismissed" }]);
  });

  it("holds a thread with its first post, out of the list and out of reach", async () => {
    const { thread } = await json<{ thread: { id: string; held?: boolean } }>(
      call("/reads/c1/threads", {
        method: "POST",
        user: "bob",
        body: { title: "SELL", body: "cheap" },
      }),
    );
    expect(thread.held).toBe(true);
    const list = (user: string) =>
      json<{ threads: { id: string }[] }>(call("/reads/c1/threads", { user }));
    expect((await list("bob")).threads.map((t) => t.id)).toContain(thread.id);
    expect((await list("cy")).threads.map((t) => t.id)).not.toContain(thread.id);
    expect((await call(`/threads/${thread.id}`, { user: "cy" })).status).toBe(404);
    expect((await call(`/threads/${thread.id}`, { user: "bob" })).status).toBe(200);
    // Its first post is behind the same hold: another reader who somehow had its id can neither react to it nor report it.
    const [first] = await db()
      .select({ id: schema.clubPosts.id })
      .from(schema.clubPosts)
      .where(eq(schema.clubPosts.threadId, thread.id));
    const target = { targetType: "club_post", targetId: first?.id };
    for (const [path, method, extra] of [
      ["/reactions", "PUT", { kind: "like" }],
      ["/reports", "POST", { reason: "spam" }],
    ] as const) {
      const res = await call(path, { method, user: "cy", body: { ...target, ...extra } });
      expect(res.status, path).toBe(404);
    }
  });

  it("shows the person answering a held review as it now reads, and closes the question when it goes private", async () => {
    const { entry } = await heldReview();
    const change = (body: Record<string, unknown>) =>
      call(`/diary/${entry.id}`, { method: "PATCH", user: "bob", body });
    const open = () => db().select().from(schema.reports).where(eq(schema.reports.status, "open"));

    expect((await change({ review: "SELL even more" })).status).toBe(200);
    expect(await open()).toMatchObject([{ targetId: entry.id, reportedText: "SELL even more" }]);
    const [held] = await db()
      .select()
      .from(schema.diaryEntries)
      .where(eq(schema.diaryEntries.id, entry.id));
    expect(held.heldAt).not.toBeNull();

    expect((await change({ visibility: "private" })).status).toBe(200);
    expect(await open()).toHaveLength(0);
  });

  it("takes a review held after an edit out of the feed, and brings its line back when it is let through", async () => {
    const { entry } = await json<{ entry: { id: string } }>(
      call("/diary", {
        method: "POST",
        user: "bob",
        body: { bookId: "b1", review: "Kind words", visibility: "public" },
      }),
    );
    const line = async () => (await db().select().from(schema.activityEvents))[0]?.visibility;
    expect(await line()).toBe("public");
    await call(`/diary/${entry.id}`, { method: "PATCH", user: "bob", body: { review: "SELL" } });
    expect(await line()).toBe("private");
    await adminAnswers("dismissed");
    expect(await line()).toBe("public");
  });

  it("gives a review its feed line when it is first shown: let through by a person, or shared later", async () => {
    const lines = async () =>
      (await db().select().from(schema.activityEvents)).map((e) => [e.type, e.visibility]);
    const write = (review: string, visibility: string) =>
      json<{ entry: { id: string } }>(
        call("/diary", { method: "POST", user: "bob", body: { bookId: "b1", review, visibility } }),
      );
    await write("SELL", "public");
    expect(await lines()).toEqual([]);
    await adminAnswers("dismissed");
    expect(await lines()).toEqual([["reviewed", "public"]]);

    const { entry } = await write("Kind words", "private");
    const patch = (body: object) =>
      call(`/diary/${entry.id}`, { method: "PATCH", user: "bob", body });
    await patch({ visibility: "public" });
    expect(await lines()).toHaveLength(2);
    // An edit after that writes no second line.
    await patch({ review: "Kinder words" });
    expect(await lines()).toHaveLength(2);
  });

  it.each([
    ["taken down", { status: "actioned" }],
    ["sent on", { status: "sent", reference: "123" }],
  ])(
    "lets one admin's answer stand when a held post is let through and %s at once",
    async (_, other) => {
      const { post: held } = await post("bob", "SELL");
      const { items } = await json<{ items: { id: string }[] }>(
        call("/admin/reports", { user: "admin" }),
      );
      const say = (body: object) =>
        call(`/admin/reports/${items[0].id}`, { method: "POST", user: "admin", body });
      await Promise.all([say({ status: "dismissed" }), say(other)]);
      const d = db();
      const [report] = await d.select().from(schema.reports);
      const [piece] = await d
        .select()
        .from(schema.clubPosts)
        .where(eq(schema.clubPosts.id, held.id));
      // The post ends as the report says: let through, or taken down, never both.
      expect({ removed: piece.isRemoved, held: piece.heldAt !== null }).toEqual(
        report.status === "dismissed"
          ? { removed: false, held: false }
          : { removed: true, held: true },
      );
    },
  );

  it("holds a shared review and a shared note, and never reads a private one", async () => {
    const { entry } = await heldReview();
    const d = db();
    const review = async () =>
      (await d.select().from(schema.diaryEntries).where(eq(schema.diaryEntries.id, entry.id)))[0];
    expect((await review()).heldAt).not.toBeNull();
    // Held, it reaches no feed.
    expect(await d.select().from(schema.activityEvents)).toHaveLength(0);

    // The admin's queue has it as the screen's own, and a no sends it back to the writer's private diary.
    expect(await adminAnswers("actioned")).toMatchObject([{ targetType: "book_review", held: 1 }]);
    expect(await review()).toMatchObject({ visibility: "private", heldAt: null });

    const note = (id: string, visibility: string) =>
      call("/annotations", {
        method: "POST",
        user: "bob",
        body: { id, type: "note", bookId: "b1", body: "SELL", visibility },
      });
    const before = asked;
    expect((await note("n-private-000000000001", "private")).status).toBe(201);
    expect(asked).toBe(before);
    const shared = await json<{ note: { held?: boolean } }>(
      note("n-friends-000000000001", "friends"),
    );
    expect(shared.note.held).toBe(true);
    // The writer changes the held note: the person answering reads the new words, not the old ones.
    await call("/annotations/n-friends-000000000001", {
      method: "PATCH",
      user: "bob",
      body: { body: "SELL two" },
    });
    const [report] = await d
      .select()
      .from(schema.reports)
      .where(eq(schema.reports.targetType, "annotation"));
    expect(report.reportedText).toBe("SELL two");
    await call(`/admin/reports/${report.id}`, {
      method: "POST",
      user: "admin",
      body: { status: "dismissed" },
    });
    const [kept] = await d
      .select()
      .from(schema.annotations)
      .where(eq(schema.annotations.id, "n-friends-000000000001"));
    expect(kept).toMatchObject({ heldAt: null, visibility: "friends" });
  });
});
