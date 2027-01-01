// An assistant a reader connected: the key, and what it opens and does not.
import { connectionsDomain, exportAccount, libraryRepo, schema, views } from "@foxing/core";
import type { MyBookState } from "@foxing/types";
import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { ago, seedPeople, seedRelease } from "./read-fixture";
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

  it("stops at ten when the last ones are asked for at once", async () => {
    for (let i = 0; i < 9; i++) await connect("ann");
    const both = await Promise.allSettled(
      [1, 2].map(() => connectionsDomain.startConnection(db(), "ann", "grok")),
    );
    expect(both.map((one) => one.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("shows the key once: only its hash is stored, and the export leaves that out too", async () => {
    const key = await connect("ann");
    expect(key).toMatch(/^fxc_[\w-]{43}$/);
    const { results } = await env.DB.prepare("SELECT * FROM connections").all();
    expect(JSON.stringify(results)).not.toContain(key.slice(4));
    expect((await exportAccount(db(), "ann")).connections).toEqual([
      { app: "grok", name: null, canWrite: true, createdAt: expect.any(Date), lastUsedAt: null },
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
    // A refused place changes nothing else sent with it: 60% of 200 pages stays page 120.
    expect((await go({ page: 80, pageCountOverride: 400 })).status).toBe(409);
    expect((await db().select().from(schema.userBooks))[0].pageCountOverride).toBeNull();
    expect(await json(go({ page: 80, back: true }))).toMatchObject({ progressPct: 40 });
  });

  it("moves the place only from the one it read, when the reader turns pages meanwhile", async () => {
    const turn = (progressPct: number, how = {}) =>
      libraryRepo.upsertProgress(db(), "ann", { bookId: "paper", locator: null, progressPct }, how);
    const from = (await turn(40))!;
    await turn(70);
    expect(await turn(50, { from, copy: { pageCountOverride: 400 } })).toBeNull();
    const now = (await libraryRepo.getUserBook(db(), "ann", "paper"))!;
    expect(now).toMatchObject({ progressPct: 70, pageCountOverride: null });
    expect((await db().select().from(schema.readThroughs))[0].progressPct).toBe(70);
    // Saved, the shelf, the copy, and the trip move as one.
    await turn(80, { from: now, copy: { pageCountOverride: 400 } });
    expect(await libraryRepo.getUserBook(db(), "ann", "paper")).toMatchObject({
      progressPct: 80,
      pageCountOverride: 400,
    });
    expect((await db().select().from(schema.readThroughs))[0].progressPct).toBe(80);
  });

  it("goes by the chapter in a classic, where the reader's own percents count differently", async () => {
    const key = await connect("ann");
    const go = (chapterId: string) =>
      withKey(key, "PUT", "/library/classic/progress", { chapterId });
    const turnTo = (chapter: number, progression: number, progressPct: number) =>
      callApi(api, "/books/classic/progress", {
        user: "ann",
        method: "PUT",
        body: {
          locator: {
            href: `text/${chapter}.xhtml`,
            type: "application/xhtml+xml",
            locations: { progression },
          },
          progressPct,
        },
      });
    // Halfway through the second chapter, which the reader's own count puts at 90%: past the third's start by weight, 80%.
    expect((await turnTo(2, 0.5, 90)).status).toBe(200);
    expect((await go("ch2")).status).toBe(409);
    expect(await db().select().from(schema.readingSessions)).toEqual([]);
    expect((await go("ch3")).status).toBe(200);
    // Forward by chapter is a day read, though the percent went down.
    expect(await db().select().from(schema.readingSessions)).toMatchObject([{ pagesRead: 0 }]);
    // Inside the third at a percent under its start by weight.
    await turnTo(3, 0.4, 75);
    expect((await go("ch3")).status).toBe(409);
    expect((await go("ch1")).status).toBe(409);
  });

  it("cannot put the reader in a chapter that has not opened to them", async () => {
    await seedPeople(["writer", "co", "ann"]);
    const [open, closed] = await seedRelease([{ userId: "ann" }]);
    const key = await connect("ann");
    await withKey(key, "PUT", "/library/rel", { status: "reading" });
    const go = (chapterId: string) => withKey(key, "PUT", "/library/rel/progress", { chapterId });
    expect((await go(closed)).status).toBe(404);
    expect(await db().select().from(schema.readerChapters)).toEqual([]);
    expect((await go(open)).status).toBe(200);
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

  it("keeps its stars out of the year others see", async () => {
    const key = await connect("ann");
    await withKey(key, "PUT", "/library/paper", { status: "finished" });
    await db()
      .insert(schema.diaryEntries)
      .values({
        userId: "ann",
        bookId: "paper",
        slug: "older",
        logDate: ago(48),
        ratingHalf: 6,
        visibility: "public",
      });
    await withKey(key, "POST", "/diary", { bookId: "paper", ratingHalf: 9 });
    const year = new Date().getUTCFullYear();
    const rating = async (viewer: string | null) =>
      (await views.recap(db(), { username: "ann" }, year, viewer))?.recap.averageRating;
    expect(await rating("ann")).toBe(4.5);
    expect(await rating("bob")).toBe(3);
    expect(await rating(null)).toBe(3);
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

  it("can still be turned off by a suspended reader, from either side", async () => {
    const [one, two] = [await connect("ann"), await connect("ann")];
    await db().update(schema.profiles).set({ isSuspended: true });
    expect((await withKey(one, "DELETE", "/connections/current")).status).toBe(200);
    const [row] = await connectionsDomain.listConnections(db(), "ann");
    const off = await callApi(api, `/connections/${row.id}`, { method: "DELETE", user: "ann" });
    expect(off.status).toBe(200);
    for (const key of [one, two]) expect((await withKey(key, "GET", "/goals")).status).toBe(401);
  });
});
