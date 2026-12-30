// An assistant a reader connected: the key, and what it opens and does not.
import { connectionsDomain, exportAccount, schema } from "@foxing/core";
import type { MyBookState } from "@foxing/types";
import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, DAY, db, fetchApi, json, seedBook, seedUser, testApi, wipe } from "./test-api";

const api = testApi();

const withKey = (key: string, method: string, path: string, body?: unknown, user?: string) =>
  fetchApi(
    api,
    new Request(`https://test.local${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
        ...(user ? { "x-test-user": user } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );

const connect = async (user: string) =>
  (
    await json<{ key: string }>(
      callApi(api, "/connections", { method: "POST", user, body: { app: "grok" } }),
    )
  ).key;

beforeEach(async () => {
  await wipe();
  await seedUser("ann", "free", {
    shareConsentAt: new Date(),
    visibility: { defaultAnnotation: "public" },
  });
  await seedUser("bob");
  await seedBook("paper", { source: "community", sourceType: "community", pageCount: 200 });
  await seedBook("classic");
  await db()
    .insert(schema.bookChapters)
    .values(
      [30, 50, 20].map((weight, i) => ({
        id: `ch${i + 1}`,
        bookId: "classic",
        position: i,
        title: `Chapter ${i + 1}`,
        href: `text/${i + 1}.xhtml`,
        spans: [{ href: `text/${i + 1}.xhtml`, from: 0, to: 1, weight }],
      })),
    );
});

describe("connecting", () => {
  it("asks for a signed-in reader with a profile, and stops at ten", async () => {
    const start = (user?: string) =>
      callApi(api, "/connections", { method: "POST", user, body: { app: "grok" } });
    expect((await start()).status).toBe(401);
    for (let i = 0; i < 10; i++) expect((await start("ann")).status).toBe(201);
    expect((await start("ann")).status).toBe(409);
    expect((await start("bob")).status).toBe(201);
  });

  it("shows the key once: only its hash is stored, and the export leaves that out too", async () => {
    const key = await connect("ann");
    expect(key).toMatch(/^fxc_[\w-]{43}$/);
    const { results } = await env.DB.prepare("SELECT * FROM connections").all();
    expect(JSON.stringify(results)).not.toContain(key.slice(4));
    expect((await exportAccount(db(), "ann")).connections).toEqual([
      { app: "grok", createdAt: expect.any(Date), lastUsedAt: null },
    ]);
  });
});

describe("a key", () => {
  it("keeps the page, the shelf, and the stars of its own reader", async () => {
    const key = await connect("ann");
    await withKey(key, "PUT", "/library/paper", { status: "reading" });
    const state = await json<MyBookState>(
      withKey(key, "PUT", "/library/paper/progress", { page: 50 }),
    );
    expect(state).toMatchObject({ status: "reading", progressPct: 25 });
    expect((await withKey(key, "POST", "/diary", { bookId: "paper", ratingHalf: 9 })).status).toBe(
      201,
    );

    // The site shows the same, and a cookie sent along changes nobody.
    expect(await json(callApi(api, "/library/paper", { user: "ann" }))).toMatchObject({
      progressPct: 25,
    });
    expect(await json(withKey(key, "GET", "/library/paper", undefined, "bob"))).toMatchObject({
      progressPct: 25,
    });
    expect(await json(callApi(api, "/library/paper", { user: "bob" }))).toMatchObject({
      status: null,
    });
  });

  it("keeps the chapter reached in a classic as the place the reader opens at", async () => {
    const key = await connect("ann");
    await withKey(key, "PUT", "/library/classic", { status: "reading" });
    const go = (chapterId: string) =>
      json<MyBookState>(withKey(key, "PUT", "/library/classic/progress", { chapterId }));
    await go("ch2");
    expect(await go("ch3")).toMatchObject({
      progressPct: 80,
      progress: { href: "text/3.xhtml", locations: { progression: 0, totalProgression: 0.8 } },
    });
    // Coming to the third finishes the second, as turning its last page does.
    const { finished } = await json<{ finished: string[] }>(
      withKey(key, "GET", "/books/classic/chapters"),
    );
    expect(finished).toEqual(["ch2"]);

    expect(
      (await withKey(key, "PUT", "/library/classic/progress", { chapterId: "no" })).status,
    ).toBe(404);
    expect((await withKey(key, "PUT", "/library/classic/progress", { page: 3 })).status).toBe(409);
  });

  it("never loses the reader's place to an older one, unless they went back", async () => {
    const key = await connect("ann");
    await withKey(key, "PUT", "/library/paper", { status: "reading" });
    const go = (body: object) => withKey(key, "PUT", "/library/paper/progress", body);
    await callApi(api, "/library/paper/progress", {
      user: "ann",
      method: "PUT",
      body: { page: 120 },
    });
    expect((await go({ page: 80 })).status).toBe(409);
    expect((await go({ page: 120 })).status).toBe(200);
    expect(await json(withKey(key, "GET", "/library/paper"))).toMatchObject({ progressPct: 60 });
    expect(await json(go({ page: 80, back: true }))).toMatchObject({ progressPct: 40 });
  });

  it("writes for its reader alone, whatever it asks", async () => {
    const key = await connect("ann");
    const note = { id: "n1", type: "comment", bookId: "paper", body: "Mine", visibility: "public" };
    expect((await withKey(key, "POST", "/annotations", note)).status).toBe(201);
    // No visibility asked: the reader's own default is public, and does not count here.
    await withKey(key, "POST", "/annotations", { ...note, id: "n2", visibility: undefined });
    await withKey(key, "POST", "/diary", { bookId: "paper", review: "Mine", visibility: "public" });
    const notes = await db().select().from(schema.annotations);
    expect(notes.map((n) => n.visibility)).toEqual(["private", "private"]);
    expect((await db().select().from(schema.diaryEntries))[0].visibility).toBe("private");
  });

  it.each([
    ["GET", "/me"],
    ["GET", "/account/export"],
    ["DELETE", "/account"],
    ["PATCH", "/me"],
    ["DELETE", "/library/paper"],
    ["DELETE", "/annotations/n1"],
    ["PATCH", "/annotations/n1"],
    ["PATCH", "/diary/d1"],
    ["GET", "/conversations"],
    ["POST", "/sync"],
    ["POST", "/companion"],
    ["POST", "/connections"],
    ["DELETE", "/connections/another"],
    ["GET", "/admin/users"],
    ["GET", "/library/paper/../../me"],
  ])("does not open %s %s", async (method, path) => {
    const res = await withKey(
      await connect("ann"),
      method,
      path,
      method === "GET" ? undefined : {},
    );
    expect(res.status).toBe(403);
  });

  it("stops at once when either side turns it off, and touches no other reader's", async () => {
    const [mine, theirs] = [await connect("ann"), await connect("bob")];
    const [row] = await connectionsDomain.listConnections(db(), "ann");
    await callApi(api, `/connections/${row.id}`, { method: "DELETE", user: "bob" });
    expect((await withKey(mine, "GET", "/library?status=want")).status).toBe(200);
    await callApi(api, `/connections/${row.id}`, { method: "DELETE", user: "ann" });
    expect((await withKey(mine, "GET", "/library?status=want")).status).toBe(401);

    expect((await withKey(theirs, "DELETE", "/connections/current")).status).toBe(200);
    expect((await withKey(theirs, "GET", "/library?status=want")).status).toBe(401);
  });

  it("ends by itself after 180 days unused, and the nightly sweep clears it", async () => {
    const key = await connect("ann");
    const later = (days: number) => new Date(Date.now() + days * DAY);
    expect(await connectionsDomain.connectionOf(db(), key, later(170))).not.toBeNull();
    expect(await connectionsDomain.connectionOf(db(), key, later(340))).not.toBeNull();
    expect(await connectionsDomain.connectionOf(db(), key, later(530))).toBeNull();
    await connectionsDomain.sweepConnections(db(), later(530));
    expect(await db().select().from(schema.connections)).toEqual([]);
  });

  it("cannot write for a suspended reader", async () => {
    const key = await connect("ann");
    await db().update(schema.profiles).set({ isSuspended: true });
    expect((await withKey(key, "PUT", "/library/paper", { status: "want" })).status).toBe(403);
  });
});
