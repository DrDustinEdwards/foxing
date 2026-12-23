import { env } from "cloudflare:test";
import { COMPANION_QUOTA, companion, companionRepo, createDb, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedUser, testApi } from "./test-api";

function stubCaller(text = "Hello, reader."): companion.CompanionCaller {
  return async function* stub() {
    yield { type: "text", delta: text };
    const none = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 };
    yield { type: "done", usage: { ...none, input: 42, output: 7, long: { ...none } } };
  };
}

function throwingCaller(error = new Error("model call failed")): companion.CompanionCaller {
  // oxlint-disable-next-line eslint/require-yield -- throws on first iteration by design, never yields
  return async function* boom() {
    throw error;
  };
}

const db = () => createDb(env.DB);

async function seedBook(): Promise<string> {
  const d = db();
  const [row] = await d
    .insert(schema.books)
    .values({
      slug: `companion-test-${crypto.randomUUID()}`,
      title: "Pride and Prejudice",
      author: "Jane Austen",
      source: "gutenberg",
      sourceType: "catalog",
      language: "en",
      description: "A comedy of manners.",
      publicationYear: 1813,
    })
    .returning({ id: schema.books.id });
  return row.id;
}

describe("companion repository (direct core calls, local D1)", () => {
  it("creates one thread per (user, book) and appends messages in order", async () => {
    const bookId = await seedBook();
    await seedUser("u_thread", "plus");

    const first = await companionRepo.getOrCreateThread(db(), "u_thread", bookId);
    const second = await companionRepo.getOrCreateThread(db(), "u_thread", bookId);
    expect(second.id).toBe(first.id);

    await companionRepo.appendMessage(db(), first.id, "user", "Hello");
    await companionRepo.appendMessage(db(), first.id, "assistant", "Hi there");
    const recent = await companionRepo.listRecentMessages(db(), first.id, 10);
    expect(recent.map((m) => m.role)).toEqual(["user", "assistant"]);
  });

  it("upserts a cached action and reads it back", async () => {
    const bookId = await seedBook();
    await companionRepo.upsertCachedAction(
      db(),
      bookId,
      "book_description",
      "First draft.",
      "claude-sonnet-5",
    );
    await companionRepo.upsertCachedAction(
      db(),
      bookId,
      "book_description",
      "Revised.",
      "claude-sonnet-5",
    );
    const row = await companionRepo.getCachedAction(db(), bookId, "book_description");
    expect(row?.content).toBe("Revised.");
  });
});

describe("fact-check selection (local D1)", () => {
  const selected = async (id: string) =>
    (await companionRepo.findBooksNeedingFactCheck(db(), 1500, [id])).length === 1;

  it("stops re-selecting a book the check gave up on, until the retry window passes", async () => {
    const bookId = await seedBook();
    await companionRepo.upsertCachedAction(db(), bookId, "book_description", "Text.", "m");
    expect(await selected(bookId)).toBe(true);

    const failedAt = new Date();
    await companionRepo.markFactCheckFailed(db(), bookId, failedAt);
    expect(await selected(bookId)).toBe(false);

    const later = new Date(failedAt.getTime() + companionRepo.FACT_CHECK_RETRY_AFTER_MS + 1);
    expect(await companionRepo.findBooksNeedingFactCheck(db(), 1500, [bookId], later)).toHaveLength(
      1,
    );
  });

  it("selects a regenerated text again, and never a text that was checked", async () => {
    const bookId = await seedBook();
    await companionRepo.upsertCachedAction(db(), bookId, "book_description", "Text.", "m");
    await companionRepo.markFactCheckFailed(db(), bookId);
    await companionRepo.upsertCachedAction(db(), bookId, "book_description", "New text.", "m");
    expect(await selected(bookId)).toBe(true);

    await companionRepo.saveFactCheck(db(), {
      bookId,
      action: "book_description",
      verdict: "ok",
      issues: [],
      original: null,
      next: null,
      costMicros: 1,
      model: "m",
    });
    expect(await selected(bookId)).toBe(false);
  });
});

describe("companion route (forged x-test-user session, API-contract layer)", () => {
  beforeEach(async () => {
    const d = db();
    await d.delete(schema.companionUsage);
    await d.delete(schema.companionMessages);
    await d.delete(schema.companionThreads);
    await d.delete(schema.profiles);
    await d.delete(schema.user);
    await d.delete(schema.books);
    queued.length = 0;
  });

  // A reader who has agreed to their text going to Anthropic.
  const seedReader = (id: string, tier: "free" | "plus") =>
    seedUser(id, tier, { aiConsentAt: new Date() });

  // What the model was sent, and the chapter digests it was asked for.
  let sent: companion.CompanionCallArgs | null = null;
  const digested: string[] = [];
  const queued: { bookId: string; chapterId: string }[] = [];

  function apiWith(caller: companion.CompanionCaller) {
    sent = null;
    digested.length = 0;
    return testApi({
      resolveCompanionCaller: () => (args) => {
        sent = args;
        return caller(args);
      },
      resolveStructuredCaller: () => async (args) => {
        const text = String(args.messages[0]?.content);
        digested.push(text);
        const none = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 };
        return {
          value: {
            summary: `SUMMARY OF ${/Chapter: [^\n]*?(One|Two|Three)/.exec(text)?.[1]}`,
            characters: [{ name: "Elizabeth", description: "second daughter" }],
          },
          usage: { ...none, long: { ...none } },
        };
      },
    });
  }

  const call = async (api: ReturnType<typeof apiWith>, userId: string, body: unknown) =>
    api.fetch(
      new Request("https://test.local/companion", {
        method: "POST",
        headers: { "x-test-user": userId, "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      {
        ...env,
        COMPANION_CACHE_QUEUE: {
          sendBatch: async (messages: { body: (typeof queued)[number] }[]) => {
            queued.push(...messages.map((m) => m.body));
          },
        },
      } as never,
    );

  /** A three-chapter book stored the way the reader reads it, one file a chapter. */
  async function seedChapters(bookId: string, count = 3): Promise<string[]> {
    const [{ slug }] = await db()
      .select({ slug: schema.books.slug })
      .from(schema.books)
      .where(eq(schema.books.id, bookId));
    const names = ["One", "Two", "Three"];
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      const name = names[i] ?? `N${i}`;
      const href = `c${i}.xhtml`;
      const body = `OPENING OF ${name}. ${"filler ".repeat(40)}ENDING OF ${name}.`;
      await env.MEDIA.put(`reader/${slug}/${href}`, `<html><body><p>${body}</p></body></html>`);
      const [row] = await db()
        .insert(schema.bookChapters)
        .values({
          bookId,
          position: i,
          title: `Chapter ${name}`,
          href,
          spans: [{ href, from: 0, to: 1, weight: 1 }],
        })
        .returning({ id: schema.bookChapters.id });
      ids.push(row.id);
    }
    return ids;
  }

  /** The reader finished the first `finished` chapters and is halfway through the next. */
  async function seedPlace(userId: string, bookId: string, chapterIds: string[], finished: number) {
    const [trip] = await db()
      .insert(schema.readThroughs)
      .values({ userId, bookId, startedAt: new Date() })
      .returning({ id: schema.readThroughs.id });
    for (const chapterId of chapterIds.slice(0, finished)) {
      await db().insert(schema.readerChapters).values({
        readThroughId: trip.id,
        chapterId,
        userId,
        bookId,
        reachedAt: new Date(),
        finishedAt: new Date(),
        source: "position",
      });
    }
    await db()
      .insert(schema.userBooks)
      .values({
        userId,
        bookId,
        status: "reading",
        progress: {
          href: `c${finished}.xhtml`,
          type: "application/xhtml+xml",
          locations: { progression: 0.5 },
        },
      });
  }

  it("sends the model summaries of finished chapters and the open chapter up to the reader's place, and nothing later", async () => {
    const bookId = await seedBook();
    await seedReader("u_reader", "plus");
    const chapters = await seedChapters(bookId);
    await seedPlace("u_reader", bookId, chapters, 1);

    const res = await call(apiWith(stubCaller()), "u_reader", { action: "story_so_far", bookId });
    expect(res.status).toBe(200);
    await res.text();

    // One digest was made, from chapter one's own text, and stored for the next reader.
    expect(digested).toHaveLength(1);
    expect(digested[0]).toContain("ENDING OF One");
    const stored = await companionRepo.listDigests(db(), chapters);
    expect(stored.map((d) => d.chapterId)).toEqual([chapters[0]]);

    expect(sent?.system).toContain("SUMMARY OF One");
    expect(sent?.system).toContain("OPENING OF Two");
    expect(sent?.system).not.toContain("ENDING OF Two");
    expect(sent?.system).not.toContain("Three");

    // Asking again makes no second digest.
    await (
      await call(apiWith(stubCaller()), "u_reader", { action: "character_map", bookId })
    ).text();
    expect(digested).toHaveLength(0);
    expect(sent?.system).toContain("Elizabeth: second daughter");
  });

  it("reads a selection just past the saved place as read, and never takes a chapter from the app", async () => {
    const bookId = await seedBook();
    await seedReader("u_sel", "plus");
    const chapters = await seedChapters(bookId);
    await seedPlace("u_sel", bookId, chapters, 0);

    const res = await call(apiWith(stubCaller()), "u_sel", {
      action: "passage_analysis",
      bookId,
      selection: { text: "ENDING OF One." },
    });
    await res.text();
    expect(sent?.system).toContain("ENDING OF One");
    expect(sent?.system).not.toContain("Two");

    // Only just past: in a long chapter, text far beyond the saved place is not taken on the app's word.
    const [{ slug }] = await db()
      .select({ slug: schema.books.slug })
      .from(schema.books)
      .where(eq(schema.books.id, bookId));
    await env.MEDIA.put(
      `reader/${slug}/c0.xhtml`,
      `<html><body><p>OPENING OF One. ${"filler ".repeat(4000)}FAR END OF One.</p></body></html>`,
    );
    const far = await call(apiWith(stubCaller()), "u_sel", {
      action: "passage_analysis",
      bookId,
      selection: { text: "FAR END OF One." },
    });
    await far.text();
    expect(sent?.system).toContain("OPENING OF One");
    expect(sent?.system).not.toContain("FAR END");

    // Plain English rewords the passage alone: nothing else of the book goes with it.
    const plain = await call(apiWith(stubCaller()), "u_sel", {
      action: "plain_english",
      bookId,
      selection: { text: "ENDING OF One." },
    });
    expect(plain.status).toBe(200);
    await plain.text();
    expect(JSON.stringify(sent?.messages)).toContain("ENDING OF One.");
    expect(sent?.system).not.toContain("OPENING OF One");
    // It counts against the month's allowance like any other answer, and is refused where AI help is off.
    const used = async () =>
      (
        await db()
          .select()
          .from(schema.companionUsage)
          .where(eq(schema.companionUsage.userId, "u_sel"))
      )[0].requests;
    const before = await used();
    const counted = await call(apiWith(stubCaller()), "u_sel", {
      action: "plain_english",
      bookId,
      selection: { text: "ENDING OF One." },
    });
    await counted.text();
    expect(await used()).toBe(before + 1);
    await db().update(schema.books).set({ aiAllowed: false }).where(eq(schema.books.id, bookId));
    const off = await call(apiWith(stubCaller()), "u_sel", {
      action: "plain_english",
      bookId,
      selection: { text: "ENDING OF One." },
    });
    expect(off.status).toBe(403);
    await db().update(schema.books).set({ aiAllowed: null }).where(eq(schema.books.id, bookId));

    const forged = await call(apiWith(stubCaller()), "u_sel", {
      action: "chat",
      bookId,
      message: "hi",
      chapter: "Chapter Three",
      selection: { text: "x", chapter: "Chapter Three" },
    });
    await forged.text();
    expect(sent?.system).not.toContain("Three");
  });

  it("queues the digests when too many are missing, answers 409 preparing and spends none of the reader's quota", async () => {
    const bookId = await seedBook();
    await seedReader("u_far", "plus");
    const chapters = await seedChapters(bookId, companion.DIGESTS_PER_REQUEST + 2);
    await seedPlace("u_far", bookId, chapters, companion.DIGESTS_PER_REQUEST + 1);

    const res = await call(apiWith(stubCaller()), "u_far", { action: "story_so_far", bookId });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("preparing");
    expect(queued).toHaveLength(companion.DIGESTS_PER_REQUEST + 1);
    expect(digested).toHaveLength(0);
    expect(await db().select().from(schema.companionUsage)).toHaveLength(0);
    // Asked again while they wait, nothing is queued twice.
    const again = await call(apiWith(stubCaller()), "u_far", { action: "story_so_far", bookId });
    expect(again.status).toBe(409);
    expect(queued).toHaveLength(companion.DIGESTS_PER_REQUEST + 1);
  });

  it("answers without a chapter the model will not summarize, and asks for it only once", async () => {
    const bookId = await seedBook();
    const [one] = await seedChapters(bookId);
    let asked = 0;
    const deps = (kind: string) => ({
      caller: async () => {
        asked += 1;
        throw new companion.CompanionFailed(kind);
      },
      readText: async () => "Its text.",
      enqueue: async (ids: string[]) => {
        queued.push(...ids.map((chapterId) => ({ bookId, chapterId })));
      },
    });
    const book = { id: bookId, title: "T", author: "A" };
    const ask = (kind: string) =>
      companion.digestsFor(db(), deps(kind), book, [{ id: one, title: "One" }]);
    expect(await ask("unavailable")).toEqual({ digests: [], pending: 1 });
    expect(queued).toHaveLength(1);
    for (let i = 0; i < 2; i++)
      expect((await ask("refusal")).digests[0].summary).toMatch(/no summary/);
    expect(asked).toBe(2);
  });

  it("makes only the catalog texts a book is missing", async () => {
    const bookId = await seedBook();
    await companionRepo.upsertCachedAction(db(), bookId, "author_bio", "Checked.", "m");
    const made: string[] = [];
    const caller: companion.CompanionCaller = async function* (args) {
      made.push(args.system);
      yield { type: "text", delta: "A man keeps a shop in a small town in 1850." };
      yield { type: "done", usage: companion.emptyUsage() };
    };
    const [book] = await db().select().from(schema.books).where(eq(schema.books.id, bookId));
    await companion.generateCachedActionsForBook(db(), caller, book);
    expect(made).toHaveLength(companion.CACHED_ACTION_NAMES.length - 1);
    const kept = await companionRepo.getCachedAction(db(), bookId, "author_bio");
    expect(kept?.content).toBe("Checked.");
  });

  it("refuses a book that does not allow AI, selected text included, and a book the reader may not open", async () => {
    await seedReader("u_owner", "plus");
    await seedReader("u_other", "plus");
    const [upload] = await db()
      .insert(schema.books)
      .values({
        slug: `u_${crypto.randomUUID()}`,
        title: "My own file",
        author: "Someone",
        source: "upload",
        sourceType: "upload",
        language: "en",
        addedBy: "u_owner",
      })
      .returning({ id: schema.books.id });
    const ask = (user: string) =>
      call(apiWith(stubCaller()), user, {
        action: "passage_analysis",
        bookId: upload.id,
        selection: { text: "private words" },
      });

    const off = await ask("u_owner");
    expect(off.status).toBe(403);
    expect(sent).toBeNull();
    expect((await ask("u_other")).status).toBe(404);

    await db().update(schema.books).set({ aiAllowed: true }).where(eq(schema.books.id, upload.id));
    expect((await ask("u_owner")).status).toBe(200);
    expect((await ask("u_other")).status).toBe(404);
    expect(sent).toBeNull();
  });

  it("sends nothing to the model until the reader agrees once, and takes a report on an answer from its own reader only", async () => {
    const bookId = await seedBook();
    await seedUser("u_new", "plus");
    await seedReader("u_nosy", "plus");
    const ask = () =>
      call(apiWith(stubCaller("An answer.")), "u_new", { action: "chat", bookId, message: "hi" });

    const before = await ask();
    expect(before.status).toBe(403);
    expect(((await before.json()) as { code: string }).code).toBe("ai_consent");
    expect(sent).toBeNull();

    const api = apiWith(stubCaller());
    expect(
      (await callApi(api, "/companion/consent", { method: "POST", user: "u_new" })).status,
    ).toBe(200);
    const after = await ask();
    expect(after.status).toBe(200);
    const done = /event: done\ndata: (.*)/.exec(await after.text())?.[1] ?? "{}";
    const { messageId, threadId } = JSON.parse(done) as { messageId: string; threadId: string };
    // The conversation is this book's: another book cannot carry it on.
    const elsewhere = { action: "chat", bookId: await seedBook(), threadId, message: "And here?" };
    const crossed = await call(api, "u_new", elsewhere);
    expect(crossed.status).toBe(404);

    const report = (user: string) =>
      callApi(api, "/reports", {
        method: "POST",
        user,
        body: { targetType: "ai_answer", targetId: messageId, reason: "other" },
      });
    expect((await report("u_nosy")).status).toBe(404);
    expect((await report("u_new")).status).toBe(201);
    const [row] = await db().select().from(schema.reports);
    expect(row).toMatchObject({
      targetType: "ai_answer",
      reportedText: "An answer.",
      reportedUserId: null,
    });
    await db().delete(schema.reports);
  });

  it("lets only the people leading a read draft its questions, with no Plus needed", async () => {
    const bookId = await seedBook();
    await seedReader("u_lead", "free");
    await seedReader("u_seat", "plus");
    const chapters = await seedChapters(bookId);
    const [read] = await db()
      .insert(schema.clubs)
      .values({
        name: "A read",
        slug: `read-${crypto.randomUUID()}`,
        creatorId: "u_lead",
        currentBookId: bookId,
      })
      .returning({ id: schema.clubs.id });
    await db()
      .insert(schema.clubMembers)
      .values([
        { clubId: read.id, userId: "u_lead", role: "owner", status: "active" },
        { clubId: read.id, userId: "u_seat", role: "member", status: "active" },
      ]);
    const draft = (user: string) =>
      call(apiWith(stubCaller()), user, {
        action: "discussion_starter",
        bookId,
        readId: read.id,
        forChapterId: chapters[1],
      });

    expect((await draft("u_seat")).status).toBe(403);
    const res = await draft("u_lead");
    expect(res.status).toBe(200);
    await res.text();
    // The leader's chapter whole, the one before it as a summary, nothing after.
    expect(sent?.system).toContain("ENDING OF Two");
    expect(sent?.system).toContain("SUMMARY OF One");
    expect(sent?.system).not.toContain("Three");

    // A meeting that discusses a run of chapters: each of them whole, named as the meeting's, and still nothing after.
    const run = (fromChapterId: string, forChapterId: string) =>
      call(apiWith(stubCaller()), "u_lead", {
        action: "discussion_starter",
        bookId,
        readId: read.id,
        forChapterId,
        fromChapterId,
      });
    const both = await run(chapters[0], chapters[1]);
    expect(both.status).toBe(200);
    await both.text();
    expect(sent?.system).toContain("ENDING OF One");
    expect(sent?.system).toContain("ENDING OF Two");
    expect(sent?.system).not.toContain("SUMMARY OF One");
    expect(sent?.system).toContain("for a meeting about the chapters from");
    expect(sent?.system).not.toContain("Three");
    expect((await run(chapters[1], chapters[0])).status).toBe(422);
  });

  it("rejects a free-tier user with 403 plus_required", async () => {
    const bookId = await seedBook();
    await seedReader("u_free", "free");
    const res = await call(apiWith(stubCaller()), "u_free", {
      action: "chat",
      bookId,
      message: "hi",
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("plus_required");
  });

  it("streams a response for a plus-tier user under quota, keyed by month, with nearLimit from 80%", async () => {
    const bookId = await seedBook();
    await seedReader("u_plus", "plus");
    const res = await call(apiWith(stubCaller("The companion's answer.")), "u_plus", {
      action: "chat",
      bookId,
      message: "What do you think of Mr. Darcy?",
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("The companion's answer.");
    expect(text).toContain("event: done");
    expect(text).toContain('"nearLimit":false');

    // Usage is keyed by the UTC month; from 80% of the ceiling, a reply's done event carries nearLimit.
    const month = eq(schema.companionUsage.userId, "u_plus");
    const [row] = await db().select().from(schema.companionUsage).where(month);
    expect(row.month).toBe(new Date().toISOString().slice(0, 7));
    await db()
      .update(schema.companionUsage)
      .set({ costCents: COMPANION_QUOTA.nearLimitCents })
      .where(month);
    const near = await call(apiWith(stubCaller()), "u_plus", {
      action: "chat",
      bookId,
      message: "hi",
    });
    expect(await near.text()).toContain('"nearLimit":true');
  });

  it("reserves quota before the model call: parallel requests cannot all pass the cap, and a failed reply still counts and surfaces as an SSE error event", async () => {
    const bookId = await seedBook();
    await seedReader("u_over", "plus");
    const usage = () =>
      db()
        .select()
        .from(schema.companionUsage)
        .where(eq(schema.companionUsage.userId, "u_over"))
        .then((rows) => rows[0]);

    // A failed reply keeps its worst-case reservation: the model may have been billed for it.
    const failed = await call(apiWith(throwingCaller()), "u_over", {
      action: "chat",
      bookId,
      message: "hi",
    });
    expect(failed.status).toBe(200);
    expect(await failed.text()).toContain("event: error");
    // The model declining is told apart from a reply that broke off, so the reader is not asked to try the same thing again.
    const declined = await call(
      apiWith(throwingCaller(new companion.CompanionFailed("refusal"))),
      "u_over",
      {
        action: "chat",
        bookId,
        message: "hi",
      },
    );
    const told = await declined.text();
    expect(told).toContain("event: refused");
    expect(told).toContain("The AI would not answer that.");
    // The question is not kept without its answer, so a second try does not store it twice.
    expect(await db().select().from(schema.companionMessages)).toHaveLength(0);
    const afterFailure = await usage();
    expect(afterFailure.requests).toBe(2);
    expect(afterFailure.costCents).toBeGreaterThan(0);

    // One cent under the ceiling: of five requests sent at once, only the first reservation fits.
    await db()
      .update(schema.companionUsage)
      .set({ costCents: COMPANION_QUOTA.ceilingCents - 1 })
      .where(eq(schema.companionUsage.userId, "u_over"));
    const api = apiWith(stubCaller());
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        call(api, "u_over", { action: "chat", bookId, message: "hi" }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 429, 429, 429, 429]);
    const refused = (await results.find((r) => r.status === 429)?.json()) as {
      code: string;
      resets_at?: string;
    };
    expect(refused.code).toBe("ai_quota");
    expect(refused.resets_at).toBeTruthy();
    await Promise.all(results.map((r) => r.text().catch(() => "")));
    expect((await usage()).requests).toBe(3);
  });

  it("rejects a cached-only action name at the validation boundary", async () => {
    const bookId = await seedBook();
    await seedReader("u_val", "plus");
    const res = await call(apiWith(stubCaller()), "u_val", {
      action: "book_description",
      bookId,
    });
    expect(res.status).toBe(422);
  });
});
