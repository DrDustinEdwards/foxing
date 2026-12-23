import { createExecutionContext, env } from "cloudflare:test";
import { memoryLimiter } from "@dustinedwards/site-api/testing";
import { createDb, releasesDomain, schema } from "@foxing/core";
import JSZip from "jszip";
import { beforeEach, describe, expect, it } from "vitest";
import { carrelKeyOffPrefix, carrelStep } from "../app/lib/carrel/site-api.server";
import { seedUser } from "./test-api";

// Carrel's chapter intake as workers/app.ts runs it, one of the site API's own routes, writing as the site owner.

// Fake test data only: not a real key.
const KEY = "test-carrel-key-0123456789abcdefghijklmnop";
const OWNER = "owner";
const db = () => createDb(env.DB);

const testEnv = (overrides: Record<string, unknown> = {}) =>
  ({
    ...env,
    CARREL_SITE_KEY: KEY,
    ADMIN_EMAIL: "Owner@Example.com",
    RATE_LIMITER: memoryLimiter(),
    ...overrides,
  }) as unknown as Env;

type Sent = {
  method?: string;
  key?: string | null;
  json?: unknown;
  body?: Uint8Array<ArrayBuffer>;
  type?: string;
  e?: Env;
};

function send(path: string, { method = "POST", key = KEY, json, body, type, e }: Sent = {}) {
  const headers: Record<string, string> = {};
  if (key) headers.authorization = `Bearer ${key}`;
  if (json !== undefined) headers["content-type"] = "application/json";
  if (type) headers["content-type"] = type;
  const request = new Request(`https://foxing.test${path}`, {
    method,
    headers,
    body: json !== undefined ? JSON.stringify(json) : body,
  });
  const kit = { url: new URL(request.url), purgeAfterWrite() {} };
  return carrelStep(request, e ?? testEnv(), createExecutionContext(), kit as never);
}

const CHAPTER = { title: "One", format: "markdown", content: "It was *late*.", status: "ready" };

async function release(userId = OWNER) {
  const made = await releasesDomain.createRelease(
    db(),
    { userId, displayName: "The Owner" },
    {
      title: "The Salt Road",
      language: "en",
      aiAllowed: false,
      rights: { basis: "own_work", statement: "I wrote this book." },
    },
  );
  return made.book;
}

const path = (bookId: string, query = "") => `/api/carrel/v1/releases/${bookId}/chapters${query}`;

beforeEach(async () => {
  for (const t of [
    schema.bookChapters,
    schema.bookRights,
    schema.books,
    schema.profiles,
    schema.user,
  ])
    await db().delete(t);
  await env.DB.prepare("DELETE FROM site_api_writes").run();
  const kept = await env.MEDIA.list({ prefix: "reader/" });
  if (kept.objects.length) await env.MEDIA.delete(kept.objects.map((o) => o.key));
  await seedUser(OWNER);
  await seedUser("other");
});

describe("Carrel's chapter intake", () => {
  it("refuses a request with no key or the wrong key, and writes nothing", async () => {
    const book = await release();
    for (const key of [null, "wrong-key-0123456789abcdefghijklmnopqrstuv"]) {
      const res = await send(path(book.id), { key, json: CHAPTER });
      expect(res?.status).toBe(401);
      expect(await res!.json()).toMatchObject({ error: "unauthorized", message: "Unauthorized." });
    }
    expect(await db().select().from(schema.bookChapters)).toEqual([]);
  });

  it("adds a chapter to the owner's release and stores its file", async () => {
    const book = await release();
    const res = await send(path(book.id), { json: CHAPTER });
    expect(res?.status).toBe(200);
    const { chapter } = (await res!.json()) as { chapter: { id: string; status: string } };
    expect(chapter.status).toBe("ready");
    const file = await env.MEDIA.get(`reader/${book.slug}/ch-${chapter.id}.xhtml`);
    expect(await file!.text()).toContain("<em>late</em>");
    expect(await db().select().from(schema.bookChapters)).toHaveLength(1);
  });

  it("replaces a chapter when its id is sent", async () => {
    const book = await release();
    const first = (await (await send(path(book.id), { json: CHAPTER }))!.json()) as {
      chapter: { id: string };
    };
    const res = await send(path(book.id), {
      json: { ...CHAPTER, chapterId: first.chapter.id, content: "Rewritten." },
    });
    expect(await res!.json()).toMatchObject({
      chapter: { id: first.chapter.id, contentVersion: 2 },
    });
    expect(await db().select().from(schema.bookChapters)).toHaveLength(1);
  });

  it("answers not found for a release of another account", async () => {
    const book = await release("other");
    const res = await send(path(book.id), { json: CHAPTER });
    expect(res?.status).toBe(404);
    expect(await db().select().from(schema.bookChapters)).toEqual([]);
  });

  it("refuses a picture linked from another site, in a plain sentence", async () => {
    const book = await release();
    const res = await send(path(book.id), {
      json: {
        ...CHAPTER,
        format: "html",
        content: `<p>Hi</p><img src="https://tracker.example/p.png" alt="">`,
      },
    });
    expect(res?.status).toBe(422);
    expect(((await res!.json()) as { message: string }).message).toBe(
      "A picture here is linked from another site. Put the picture in the file itself.",
    );
  });

  it("refuses a body that is not a chapter", async () => {
    const book = await release();
    const noText = await send(path(book.id), { json: { title: "No text" } });
    expect(noText?.status).toBe(422);
    expect(((await noText!.json()) as { message: string }).message).toMatch(/^- content: /m);
    const noTitle = await send(path(book.id, "?status=draft"), {
      body: new Uint8Array([1]),
      type: "application/octet-stream",
    });
    expect(noTitle?.status).toBe(422);
  });

  it("takes a Word file as the body, its fields in the query", async () => {
    const book = await release();
    const zip = new JSZip();
    zip.file(
      "word/document.xml",
      `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Typed in Word.</w:t></w:r></w:p></w:body></w:document>`,
    );
    const res = await send(path(book.id, "?title=From%20Word&status=draft"), {
      body: new Uint8Array(await zip.generateAsync({ type: "uint8array" })),
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    expect(res?.status).toBe(200);
    const { chapter } = (await res!.json()) as { chapter: { id: string; status: string } };
    expect(chapter.status).toBe("draft");
    const file = await env.MEDIA.get(`reader/${book.slug}/ch-${chapter.id}.xhtml`);
    expect(await file!.text()).toContain("Typed in Word.");
  });

  it("answers a resend under the same change id with the first answer, and adds one chapter", async () => {
    const book = await release();
    const at = path(book.id, "?changeId=11111111-1111-4111-8111-111111111111");
    const first = await send(at, { json: CHAPTER });
    const again = await send(at, { json: CHAPTER });
    expect(again?.headers.get("idempotent-replayed")).toBe("true");
    expect(await again!.json()).toEqual(await first!.json());
    expect(await db().select().from(schema.bookChapters)).toHaveLength(1);
    const other = await send(at, { json: { ...CHAPTER, content: "Different." } });
    expect(other?.status).toBe(422);
    expect(await other!.json()).toMatchObject({ error: "refused" });
  });

  it("refuses a change id it cannot replay, before writing", async () => {
    const book = await release();
    const res = await send(path(book.id, "?changeId=a%20b"), { json: CHAPTER });
    expect(res?.status).toBe(422);
    expect(await db().select().from(schema.bookChapters)).toEqual([]);
  });

  it("answers as the site API does when the limit is spent or the counter fails", async () => {
    const book = await release();
    const spent = await send(path(book.id), {
      json: CHAPTER,
      e: testEnv({ RATE_LIMITER: memoryLimiter(() => false) }),
    });
    expect(spent?.status).toBe(429);
    expect(await spent!.json()).toMatchObject({
      error: "rate-limited",
      message: "Too many requests.",
    });
    const down = await send(path(book.id), {
      json: CHAPTER,
      e: testEnv({ RATE_LIMITER: undefined }),
    });
    expect(down?.status).toBe(503);
    expect(await down!.json()).toMatchObject({ error: "unavailable" });
    expect(await db().select().from(schema.bookChapters)).toEqual([]);
  });

  it("counts Carrel's writes on the key's budget and a keyless caller on its address", async () => {
    const book = await release();
    const keys: string[] = [];
    const counting = memoryLimiter((key) => (keys.push(key), true));
    await send(path(book.id), { json: CHAPTER, e: testEnv({ RATE_LIMITER: counting }) });
    await send(path(book.id), { key: null, json: CHAPTER, e: testEnv({ RATE_LIMITER: counting }) });
    expect(keys[0]).toContain("carrel:site-key");
    expect(keys[1]).toContain("carrel:ip:");
  });

  it("refuses everything when the site has no key, or one too short", async () => {
    const book = await release();
    for (const CARREL_SITE_KEY of [undefined, "short"]) {
      const res = await send(path(book.id), { json: CHAPTER, e: testEnv({ CARREL_SITE_KEY }) });
      expect(res?.status).toBe(503);
      expect(await res!.json()).toMatchObject({ error: "not-configured" });
    }
  });

  it("says so when the site owner has no account", async () => {
    const book = await release();
    const res = await send(path(book.id), {
      json: CHAPTER,
      e: testEnv({ ADMIN_EMAIL: "nobody@example.com" }),
    });
    expect(res?.status).toBe(422);
    expect(await res!.json()).toMatchObject({
      message: "The site owner has no Foxing account yet.",
    });
  });

  it("the key is still refused on the session route (off its prefix)", async () => {
    const request = new Request("https://foxing.test/api/v1/releases/x/chapters", {
      method: "POST",
      headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
      body: JSON.stringify(CHAPTER),
    });
    const res = await carrelKeyOffPrefix(request, testEnv(), createExecutionContext(), {} as never);
    expect(res?.status).toBe(401);
  });
});
