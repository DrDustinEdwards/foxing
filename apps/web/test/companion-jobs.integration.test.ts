import { env } from "cloudflare:test";
import { companion, createDb, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CacheJobMessage,
  enqueueCompanionCache,
  enqueueFactCheck,
  queue,
} from "../workers/companion-jobs";
import { runSteps } from "../workers/sweeps";
import { seedBook } from "./test-api";

// What a failed model call costs: which messages are sent, tried again, given up on and left alone the next day.
const db = () => createDb(env.DB);
/** What the model API answers. */
let answer: () => Response;
const refuses = (status: number, type: string) => () =>
  Response.json({ type: "error", error: { type, message: "" } }, { status });
vi.stubGlobal("fetch", async () => answer());

const sent: CacheJobMessage[][] = [];
const workerEnv = (over: Record<string, unknown> = {}) =>
  ({
    ...env,
    ANTHROPIC_API_KEY: "sample",
    COMPANION_CACHE_QUEUE: {
      sendBatch: async (some: { body: CacheJobMessage }[]) => {
        sent.push(some.map((m) => m.body));
      },
    },
    ...over,
  }) as unknown as Env;

async function deliver(body: CacheJobMessage, attempts: number, e = workerEnv()) {
  const did: string[] = [];
  const message = {
    body,
    attempts,
    ack: () => did.push("ack"),
    retry: (o?: { delaySeconds?: number }) => did.push(`retry ${o?.delaySeconds}`),
  };
  const batch = { messages: [message], ackAll: () => did.push("ackAll") };
  await queue(batch as never, e);
  return did;
}

const texts = (bookId: string) =>
  db()
    .insert(schema.bookAiCache)
    .values(
      companion.CACHED_ACTION_NAMES.map((action) => ({
        bookId,
        action,
        content: "A text.",
        generatedAt: new Date(),
        model: "test",
      })),
    );

beforeEach(async () => {
  sent.length = 0;
  answer = refuses(400, "invalid_request_error");
  await db().delete(schema.bookAiCache);
  await db().delete(schema.books);
  for (const key of (await env.APP_KV.list({ prefix: "companion-" })).keys)
    await env.APP_KV.delete(key.name);
  await seedBook("b1");
  await seedBook("b2");
});

describe("the companion queue", () => {
  it("waits longer for a rate limit each time and never gives the book up", async () => {
    answer = refuses(429, "rate_limit_error");
    for (const body of [{ bookId: "b1" }, { bookId: "b1", factCheck: true as const }]) {
      if (body.factCheck) await texts("b1");
      expect(await deliver(body, 5)).toEqual(["retry 300"]);
    }
    const rows = await db().select().from(schema.bookAiCache);
    expect(rows.every((row) => row.checkFailedAt === null)).toBe(true);
  });

  it("gives a book up after three billed failures, and the next day's run leaves it out", async () => {
    expect(await deliver({ bookId: "b1" }, 2)).toEqual(["retry 120"]);
    expect(await deliver({ bookId: "b1" }, 3)).toEqual(["ack"]);
    await enqueueCompanionCache(workerEnv());
    expect(sent).toEqual([[{ bookId: "b2" }]]);
  });

  it("leaves out every book given up on, past the 1,000 keys one KV list names", async () => {
    const failed = (id: string) => env.APP_KV.put(`companion-cache:failed:${id}`, "x");
    // The book's own key sorts after the other thousand, so it is on the list's second page.
    await Promise.all(Array.from({ length: 1000 }, (_, i) => failed(`a${i}`)));
    await failed("b1");
    await enqueueCompanionCache(workerEnv());
    expect(sent).toEqual([[{ bookId: "b2" }]]);
  });

  it("gives up at once on a reply cut off at its limit, and marks the fact check", async () => {
    await texts("b1");
    answer = () =>
      Response.json({
        type: "message",
        role: "assistant",
        content: [{ type: "text", text: "{" }],
        stop_reason: "max_tokens",
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    expect(await deliver({ bookId: "b1", factCheck: true }, 1)).toEqual(["ack"]);
    const rows = await db()
      .select()
      .from(schema.bookAiCache)
      .where(eq(schema.bookAiCache.bookId, "b1"));
    expect(rows.every((row) => row.checkFailedAt !== null)).toBe(true);
  });

  it("drops the batch, with the reason logged, when there is no key", async () => {
    const e = workerEnv({ ANTHROPIC_API_KEY: undefined });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await deliver({ bookId: "b1" }, 1, e)).toEqual(["ackAll"]);
    const lines = logged.mock.calls.flat().join(" ");
    logged.mockRestore();
    expect(lines).toContain("companion_not_configured");
    expect(lines).toContain("ANTHROPIC_API_KEY");
  });
});

describe("the daily companion jobs", () => {
  it("fails without sending when nothing of the last batch was written, then starts afresh", async () => {
    await enqueueCompanionCache(workerEnv());
    expect(sent.flat()).toHaveLength(2);
    await expect(enqueueCompanionCache(workerEnv())).rejects.toThrow(/still uncached/);
    expect(sent.flat()).toHaveLength(2);
    await enqueueCompanionCache(workerEnv());
    expect(sent.flat()).toHaveLength(4);
    await texts("b1");
    await enqueueCompanionCache(workerEnv());
    expect(sent.at(-1)).toEqual([{ bookId: "b2" }]);
  });

  it("sends fact checks in batches the queue takes, once a day, and refuses a list that is not one", async () => {
    await env.APP_KV.put("companion-fact-check:only", '"b1"');
    await expect(enqueueFactCheck(workerEnv())).rejects.toThrow(/not a JSON array/);
    await env.APP_KV.delete("companion-fact-check:only");
    for (let i = 0; i < 101; i++) {
      await seedBook(`f${i}`);
      await texts(`f${i}`);
    }
    await enqueueFactCheck(workerEnv());
    expect(sent.map((batch) => batch.length)).toEqual([100, 1]);
    await enqueueFactCheck(workerEnv());
    expect(sent).toHaveLength(2);
  });
});

describe("a job of several steps", () => {
  it("runs every step and names each one that failed", async () => {
    const last = vi.fn(async () => "done");
    const run = runSteps({
      first: async () => {
        throw new Error("no table");
      },
      second: async () => {
        throw new Error("no key");
      },
      last,
    });
    await expect(run).rejects.toThrow("first: no table; second: no key");
    expect(last).toHaveBeenCalled();
  });
});
