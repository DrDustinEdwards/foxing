import { env } from "cloudflare:test";
import { readThroughsRepo, schema } from "@foxing/core";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { callApi, seedUser, testApi, seedBook, db, DAY, wipe } from "./test-api";

const call = (path: string, req?: Parameters<typeof callApi>[2]) => callApi(testApi(), path, req);

async function push(user: string, ops: unknown[]) {
  const res = await call("/sync", { method: "POST", user, body: { ops } });
  return (await res.json()) as {
    results: {
      id: string;
      status: string;
      action: string;
      reason?: string;
      keptPrivate?: string | null;
    }[];
  };
}

const shelfOp = (id: string, clientTs: number, status: string) => ({
  id,
  resource: "user_book",
  verb: "update",
  clientTs,
  payload: { bookId: "b1", status },
});

async function userBookRow(user: string) {
  const [row] = await db()
    .select()
    .from(schema.userBooks)
    .where(and(eq(schema.userBooks.userId, user), eq(schema.userBooks.bookId, "b1")));
  return row;
}

async function eventTypes(user: string) {
  const rows = await db()
    .select({ type: schema.activityEvents.type })
    .from(schema.activityEvents)
    .where(eq(schema.activityEvents.userId, user));
  return rows.map((r) => r.type);
}

/** Every insert into the table fails, as it does while the store is down. */
const storeFails = (table: string) =>
  env.DB.prepare(
    `CREATE TRIGGER store_down BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'down'); END`,
  ).run();
const storeWorks = () => env.DB.prepare("DROP TRIGGER IF EXISTS store_down").run();

describe("sync API (web -> api -> core -> D1)", () => {
  beforeEach(wipe);
  // A test that fails while the store is down must not leave it down for the tests after it.
  afterEach(storeWorks);

  it("create is applied, and a replayed create is an idempotent no-op", async () => {
    await seedUser("alice");
    await seedBook("b1");
    const op = {
      id: "ann-1",
      resource: "annotation",
      verb: "create",
      clientTs: 1000,
      payload: {
        bookId: "b1",
        type: "highlight",
        color: "yellow",
        quote: "hello world",
        locator: { href: "x", type: "application/xhtml+xml" },
      },
    };
    const first = await push("alice", [op]);
    expect(first.results[0]).toMatchObject({ status: "applied", action: "insert" });

    const replay = await push("alice", [op]);
    expect(replay.results[0]).toMatchObject({ status: "skipped", reason: "replay" });

    const rows = await db()
      .select()
      .from(schema.annotations)
      .where(eq(schema.annotations.id, "ann-1"));
    expect(rows).toHaveLength(1);
    expect(rows[0].normalizedText).toBe("hello world");
  });

  it("saves a passage from outside Foxing, whose book is null", async () => {
    await seedUser("alice");
    const pushed = await push("alice", [
      {
        id: "cp-1",
        resource: "annotation",
        verb: "create",
        clientTs: 1000,
        payload: {
          type: "commonplace",
          bookId: null,
          quote: "Only connect.",
          sourceTitle: "Howards End",
          visibility: "private",
        },
      },
    ]);
    expect(pushed.results[0]).toMatchObject({ status: "applied", action: "insert" });
    expect(await db().select().from(schema.annotations)).toMatchObject([
      { id: "cp-1", bookId: null, sourceTitle: "Howards End" },
    ]);
    // Any other note is about a book here.
    const bookless = { type: "comment", bookId: null, body: "Lost.", visibility: "private" };
    const refused = await push("alice", [
      { id: "c-1", resource: "annotation", verb: "create", clientTs: 1000, payload: bookless },
    ]);
    expect(refused.results[0]).toMatchObject({ status: "skipped", error: "invalid_payload" });
  });

  it("takes a mistaken Finished back whatever status follows it soon after, and keeps one that stood", async () => {
    await seedUser("alice");
    await seedBook("b1");
    const trips = () => db().select().from(schema.readThroughs);
    const at = Date.now() - DAY;
    await push("alice", [shelfOp("s1", at, "finished")]);
    await push("alice", [shelfOp("s2", at + 60_000, "paused")]);
    expect(await trips()).toMatchObject([{ finishedAt: null }]);
    await push("alice", [shelfOp("s3", at + 120_000, "finished")]);
    await push("alice", [shelfOp("s4", at + 3_600_000, "abandoned")]);
    expect(await trips()).toMatchObject([{ finishedAt: new Date(at + 120_000) }]);
  });

  it("keeps one open trip through a book, however two saves meet", async () => {
    await seedUser("alice");
    await seedBook("b1");
    const trips = () => db().select().from(schema.readThroughs);
    const at = Date.now() - DAY;
    const save = (when: number) =>
      readThroughsRepo.recordReadThrough(db(), "alice", "b1", "reading", new Date(when));
    await Promise.all([save(at), save(at)]);
    expect(await trips()).toHaveLength(1);
    // One save takes a slip of Finished back while a later one starts the book again.
    const slip = at + 60_000;
    const again = at + 3_600_000;
    for (const [first, second] of [
      [slip, again],
      [again, slip],
    ]) {
      await db()
        .update(schema.readThroughs)
        .set({ finishedAt: new Date(at) });
      await Promise.all([save(first), save(second)]);
      expect((await trips()).filter((t) => !t.finishedAt)).toHaveLength(1);
    }
  });

  it("update obeys row-level LWW: older op skipped, newer op applied", async () => {
    await seedUser("alice");
    await seedBook("b1");
    await push("alice", [
      {
        id: "ann-2",
        resource: "annotation",
        verb: "create",
        clientTs: 2000,
        payload: { bookId: "b1", type: "note", body: "v1" },
      },
    ]);

    const stale = await push("alice", [
      {
        id: "ann-2",
        resource: "annotation",
        verb: "update",
        clientTs: 1500,
        payload: { body: "stale" },
      },
    ]);
    expect(stale.results[0]).toMatchObject({ status: "skipped", reason: "stale" });

    const fresh = await push("alice", [
      {
        id: "ann-2",
        resource: "annotation",
        verb: "update",
        clientTs: 3000,
        payload: { body: "v2" },
      },
    ]);
    expect(fresh.results[0]).toMatchObject({ status: "applied", action: "update" });

    const [row] = await db()
      .select()
      .from(schema.annotations)
      .where(eq(schema.annotations.id, "ann-2"));
    expect(row.body).toBe("v2");
  });

  it("a queued review goes through the word filter: refused words are kept, and only as private", async () => {
    await seedUser("alice");
    await seedBook("b1");
    const review = (id: string, text: string) => ({
      id,
      resource: "diary",
      verb: "create",
      clientTs: 5000,
      payload: { bookId: "b1", review: text, visibility: "public" },
    });
    const { results } = await push("alice", [review("d-fine", "Loved it"), review("d-bad", "kys")]);
    // The phone is told why the one it meant to share was not.
    expect(results.map((r) => r.keptPrivate ?? null)).toEqual([null, "not_allowed"]);
    // Sent again, it is the same entry.
    await push("alice", [review("d-fine", "Loved it")]);
    const rows = await db().select().from(schema.diaryEntries).orderBy(schema.diaryEntries.id);
    expect(rows.map((r) => [r.id, r.review, r.visibility])).toEqual([
      ["d-bad", "kys", "private"],
      ["d-fine", "Loved it", "public"],
    ]);
  });

  it("a queued shelf change for a book the reader may not see is refused for good", async () => {
    await seedUser("alice");
    await seedUser("bob");
    await seedBook("b1", { sourceType: "upload", addedBy: "bob" });
    const res = await push("alice", [shelfOp("ub-hidden", 1000, "want")]);
    expect(res.results[0]).toMatchObject({ status: "skipped", error: "invalid_payload" });
    expect(await userBookRow("alice")).toBeUndefined();
  });

  it("a place saved in a book not on the shelf starts it, as saving online does", async () => {
    await seedUser("alice");
    await seedBook("b1");
    const place = (clientTs: number, progressPct: number) => ({
      id: `ub-${clientTs}`,
      resource: "user_book",
      verb: "update",
      clientTs,
      payload: { bookId: "b1", progressPct },
    });
    await push("alice", [place(5000, 10)]);
    await push("alice", [place(6000, 30)]);
    const [row] = await db().select().from(schema.userBooks);
    expect(row).toMatchObject({ status: "reading", progressPct: 30 });
    expect(row.startedAt?.getTime()).toBe(5000);
    // One trip through the book, at the place last saved.
    const trips = await db().select().from(schema.readThroughs);
    expect(trips).toHaveLength(1);
    expect(trips[0]).toMatchObject({ progressPct: 30, finishedAt: null });
  });

  it("takes a queued write that still carries a field Foxing no longer keeps", async () => {
    await seedUser("alice");
    await seedBook("b1");
    const word = { word: "foxing", definition: "n.", aiContext: "old" };
    const { results } = await push("alice", [
      {
        ...shelfOp("s1", 1000, "want"),
        payload: { bookId: "b1", status: "want", personalNotes: "old" },
      },
      { id: "v-1", resource: "vocabulary", verb: "create", clientTs: 1000, payload: word },
      { id: "v-1", resource: "vocabulary", verb: "update", clientTs: 2000, payload: word },
    ]);
    expect(results.map((r) => r.status)).toEqual(["applied", "applied", "applied"]);
  });

  it("user_book progress: greatest client_ts wins regardless of arrival order", async () => {
    await seedUser("alice");
    await seedBook("b1");
    await push("alice", [
      {
        id: "ub-op-late",
        resource: "user_book",
        verb: "update",
        clientTs: 5000,
        payload: { bookId: "b1", status: "reading", progressPct: 80 },
      },
    ]);
    const older = await push("alice", [
      {
        id: "ub-op-early",
        resource: "user_book",
        verb: "update",
        clientTs: 4000,
        payload: { bookId: "b1", status: "reading", progressPct: 40 },
      },
    ]);
    expect(older.results[0]).toMatchObject({ status: "skipped", reason: "stale" });

    const [row] = await db()
      .select()
      .from(schema.userBooks)
      .where(and(eq(schema.userBooks.userId, "alice"), eq(schema.userBooks.bookId, "b1")));
    expect(row.progressPct).toBe(80);

    // "Finished" taken back within minutes is a slip, not a re-read; a week later it is one, and it keeps the first finish.
    const week = 7 * 24 * 60 * 60_000;
    for (const [clientTs, status] of [
      [5500, "finished"],
      [5600, "reading"],
      [6000, "finished"],
      [week, "reading"],
      [2 * week, "finished"],
    ] as const) {
      await push("alice", [
        {
          id: `ub-op-${clientTs}`,
          resource: "user_book",
          verb: "update",
          clientTs,
          payload: { bookId: "b1", status },
        },
      ]);
    }
    const throughs = await db()
      .select()
      .from(schema.readThroughs)
      .orderBy(schema.readThroughs.startedAt);
    expect(throughs.map((t) => t.finishedAt?.getTime())).toEqual([6000, 2 * week]);
  });

  it("delete is idempotent (deleting a missing row succeeds)", async () => {
    await seedUser("alice");
    await seedBook("b1");
    await push("alice", [
      {
        id: "v-1",
        resource: "vocabulary",
        verb: "create",
        clientTs: 100,
        payload: { word: "foxing", definition: "n." },
      },
    ]);
    const del1 = await push("alice", [
      { id: "v-1", resource: "vocabulary", verb: "delete", clientTs: 200 },
    ]);
    expect(del1.results[0]).toMatchObject({ status: "applied", action: "delete" });
    const del2 = await push("alice", [
      { id: "v-1", resource: "vocabulary", verb: "delete", clientTs: 300 },
    ]);
    expect(del2.results[0]).toMatchObject({ status: "skipped", reason: "missing_ok" });
  });

  it("a word marked mastered on the phone is an update of the whole word", async () => {
    await seedUser("alice");
    const word = { word: "foxing", definition: "n." };
    await push("alice", [
      { id: "v-1", resource: "vocabulary", verb: "create", clientTs: 100, payload: word },
    ]);
    const marked = await push("alice", [
      {
        id: "v-1",
        resource: "vocabulary",
        verb: "update",
        clientTs: 200,
        payload: { ...word, mastered: true },
      },
    ]);
    expect(marked.results[0]).toMatchObject({ status: "applied", action: "update" });
    const [row] = await db().select().from(schema.vocabulary);
    expect(row).toMatchObject({ word: "foxing", mastered: true });
  });

  it("sessions are append-only: a create sticks, an update is a no-op", async () => {
    await seedUser("alice");
    await seedBook("b1");
    const create = await push("alice", [
      {
        id: "sess-1",
        resource: "session",
        verb: "create",
        clientTs: 100,
        payload: { bookId: "b1", startedAt: 100, endedAt: 200, pagesRead: 5 },
      },
    ]);
    expect(create.results[0]).toMatchObject({ status: "applied", action: "insert" });
    const update = await push("alice", [
      {
        id: "sess-1",
        resource: "session",
        verb: "update",
        clientTs: 300,
        payload: { bookId: "b1", startedAt: 100, pagesRead: 99 },
      },
    ]);
    expect(update.results[0]).toMatchObject({ status: "skipped", reason: "append_only" });
    const [row] = await db()
      .select()
      .from(schema.readingSessions)
      .where(eq(schema.readingSessions.id, "sess-1"));
    expect(row.pagesRead).toBe(5);
  });

  it("a queued note the gate will not share is kept, private, and the answer says why", async () => {
    await seedUser("alice");
    await seedBook("b1");
    const note = (id: string, extra: Record<string, unknown>) => ({
      id,
      resource: "annotation",
      verb: "create",
      clientTs: Date.now(),
      payload: { bookId: "b1", type: "note", body: "a thought", ...extra },
    });
    const { results } = await push("alice", [
      note("n-old", { visibility: "club" }),
      note("n-read", { visibility: "read", readId: "no-such-read" }),
      // An older app sends null for what it leaves out; the note is kept all the same.
      note("n-mine", { color: null, chapterId: null, locator: null }),
      // An old visibility with a read, and a reply to a note that has gone since: both are the reader's own words.
      note("n-both", { visibility: "club", readId: "no-such-read" }),
      note("n-reply", { parentId: "no-such-note" }),
    ]);
    expect(results.map((r) => [r.status, r.keptPrivate])).toEqual([
      ["applied", "unknown_visibility"],
      ["applied", "seat_ended"],
      ["applied", null],
      ["applied", "unknown_visibility"],
      ["applied", "not_allowed"],
    ]);
    const rows = await db().select().from(schema.annotations);
    expect(rows).toHaveLength(5);
    for (const r of rows) expect([r.visibility, r.clubId]).toEqual(["private", null]);
    const change = await push("alice", [
      {
        id: "n-mine",
        resource: "annotation",
        verb: "update",
        clientTs: Date.now() + 1,
        payload: { visibility: "club" },
      },
    ]);
    expect(change.results[0]).toMatchObject({
      status: "applied",
      keptPrivate: "unknown_visibility",
    });
  });

  it("ops are scoped to the session user (payload cannot forge another user's row)", async () => {
    await seedUser("alice");
    await seedUser("bob");
    await seedBook("b1");
    await push("alice", [
      {
        id: "ann-x",
        resource: "annotation",
        verb: "create",
        clientTs: 100,
        payload: {
          bookId: "b1",
          type: "highlight",
          color: "yellow",
          quote: "mine",
          user_id: "bob",
        },
      },
    ]);
    const [row] = await db()
      .select()
      .from(schema.annotations)
      .where(eq(schema.annotations.id, "ann-x"));
    expect(row.userId).toBe("alice");
  });

  it("another reader's rows are out of reach by their ids, and the answer is final", async () => {
    await seedUser("alice");
    await seedUser("bob");
    await seedBook("b1");
    const payloads = {
      annotation: { bookId: "b1", type: "note", body: "mine" },
      diary: { bookId: "b1", review: "mine" },
      vocabulary: { word: "mine", definition: "n." },
      session: { bookId: "b1", startedAt: 100, pagesRead: 5 },
    };
    const ops = (verb: string, clientTs: number, change = {}) =>
      Object.entries(payloads).map(([resource, payload]) => ({
        id: `${resource}-1`,
        resource,
        verb,
        clientTs,
        payload: { ...payload, ...change },
      }));
    const rows = () =>
      Promise.all(
        [schema.annotations, schema.diaryEntries, schema.vocabulary, schema.readingSessions].map(
          (t) => db().select().from(t),
        ),
      );
    await push("alice", ops("create", 100));
    const before = await rows();
    expect(before.map((r) => r.length)).toEqual([1, 1, 1, 1]);
    const theirs = { body: "bob's", review: "bob's", word: "bob's", pagesRead: 99 };
    for (const verb of ["create", "update", "delete"]) {
      const { results } = await push("bob", ops(verb, 200, theirs));
      expect(
        results.map((r) => r.status),
        verb,
      ).toEqual(["skipped", "skipped", "skipped", "skipped"]);
      for (const r of results) expect(r, `${verb} ${r.id}`).not.toHaveProperty("retry");
    }
    expect(await rows()).toEqual(before);
    // Nor did the session count toward Bob's streak.
    expect((await db().select().from(schema.readingStreaks)).map((r) => r.userId)).toEqual([
      "alice",
    ]);
  });

  const annOp = (id: string, clientTs: number, verb = "create") => ({
    id,
    resource: "annotation",
    verb,
    clientTs,
    payload: { bookId: "b1", type: "highlight", color: "yellow", quote: id },
  });

  it("a shelf change queued offline is stamped and announced like PUT /library, at the reader's time", async () => {
    await seedUser("alice");
    await seedBook("b1");
    const at = Date.now() - 60_000;
    const first = await push("alice", [
      shelfOp("sh-1", at, "reading"),
      shelfOp("sh-2", at + 1000, "finished"),
    ]);
    expect(first.results.map((r) => r.status)).toEqual(["applied", "applied"]);

    const row = await userBookRow("alice");
    expect(row.status).toBe("finished");
    expect(row.startedAt?.getTime()).toBe(at);
    expect(row.finishedAt?.getTime()).toBe(at + 1000);
    expect(row.updatedAt?.getTime()).toBe(at + 1000);

    expect((await eventTypes("alice")).sort()).toEqual(["finished_book", "started_book"]);

    // Finishing again is not announced twice.
    await push("alice", [shelfOp("sh-3", at + 2000, "finished")]);
    expect(await eventTypes("alice")).toHaveLength(2);
  });

  it("a client time far in the future is clamped so it cannot win every later edit", async () => {
    await seedUser("alice");
    await seedBook("b1");
    const farFuture = Date.now() + 365 * 86_400_000;
    await push("alice", [annOp("ann-f", farFuture)]);
    const [row] = await db()
      .select()
      .from(schema.annotations)
      .where(eq(schema.annotations.id, "ann-f"));
    expect(row.updatedAt!.getTime()).toBeLessThan(Date.now() + 6 * 60_000);
    const edit = await push("alice", [
      {
        id: "ann-f",
        resource: "annotation",
        verb: "update",
        clientTs: Date.now() + 10 * 60_000,
        payload: { body: "later" },
      },
    ]);
    expect(edit.results[0].status).toBe("applied");
  });

  it("a store error is marked retry, so the device keeps the op; a bad payload is final", async () => {
    await seedUser("alice");
    const shelve = (bookId: string) =>
      push("alice", [
        {
          id: "ub-1",
          resource: "user_book",
          verb: "create",
          clientTs: Date.now(),
          payload: { bookId, status: "reading" },
        },
      ]);
    await seedBook("here");
    await storeFails("user_books");
    expect((await shelve("here")).results[0]).toMatchObject({
      status: "skipped",
      error: "apply_failed",
      retry: true,
    });
    await storeWorks();
    // A book that is gone will be refused every time: final, so the phone stops sending it.
    const gone = await push("alice", [annOp("ann-fk", Date.now())]);
    for (const { results } of [gone, await shelve("gone")]) {
      expect(results[0]).toMatchObject({ status: "skipped", error: "invalid_payload" });
      expect(results[0]).not.toHaveProperty("retry");
    }
    const bad = await push("alice", [
      {
        id: "ann-bad",
        resource: "annotation",
        verb: "create",
        clientTs: Date.now(),
        payload: { type: 5 },
      },
    ]);
    expect(bad.results[0]).toMatchObject({ status: "skipped", error: "invalid_payload" });
    expect(bad.results[0]).not.toHaveProperty("retry");
  });

  it("a session whose insert failed is retried and then records its streak", async () => {
    await seedUser("alice");
    const op = {
      id: "ses-1",
      resource: "session",
      verb: "create",
      clientTs: Date.now(),
      payload: { bookId: "b1", startedAt: Date.now(), pagesRead: 5 },
    };
    await seedBook("b1");
    await storeFails("reading_sessions");
    expect((await push("alice", [op])).results[0]).toMatchObject({ retry: true });
    await storeWorks();
    expect((await push("alice", [op])).results[0]).toMatchObject({ status: "applied" });
    const [streak] = await db().select().from(schema.readingStreaks);
    // The try that failed counted nothing: the five pages are there once.
    expect(streak).toMatchObject({ currentStreak: 1, totalPagesRead: 5 });
  });
});
