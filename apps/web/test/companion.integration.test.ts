import { env } from "cloudflare:test";
import { COMPANION_QUOTA, type companion, companionRepo, createDb, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { seedUser, testApi } from "./test-api";

function stubCaller(text = "Hello, reader."): companion.CompanionCaller {
  return async function* stub() {
    yield { type: "text", delta: text };
    const none = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 };
    yield { type: "done", usage: { ...none, input: 42, output: 7, long: { ...none } } };
  };
}

function throwingCaller(): companion.CompanionCaller {
  // oxlint-disable-next-line eslint/require-yield -- throws on first iteration by design, never yields
  return async function* boom() {
    throw new Error("model call failed");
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
  });

  function apiWith(caller: companion.CompanionCaller) {
    return testApi({
      resolveCompanionCaller: () => caller,
    });
  }

  const call = async (api: ReturnType<typeof apiWith>, userId: string, body: unknown) =>
    api.fetch(
      new Request("https://test.local/companion", {
        method: "POST",
        headers: { "x-test-user": userId, "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      env as never,
    );

  it("rejects a free-tier user with 403 plus_required", async () => {
    const bookId = await seedBook();
    await seedUser("u_free", "free");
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
    await seedUser("u_plus", "plus");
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
    expect(row.day).toBe(new Date().toISOString().slice(0, 7));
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
    await seedUser("u_over", "plus");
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
    const afterFailure = await usage();
    expect(afterFailure.requests).toBe(1);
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
    expect(refused.code).toBe("quota");
    expect(refused.resets_at).toBeTruthy();
    await Promise.all(results.map((r) => r.text().catch(() => "")));
    expect((await usage()).requests).toBe(2);
  });

  it("rejects a cached-only action name at the validation boundary", async () => {
    const bookId = await seedBook();
    await seedUser("u_val", "plus");
    const res = await call(apiWith(stubCaller()), "u_val", {
      action: "book_description",
      bookId,
    });
    expect(res.status).toBe(422);
  });
});
