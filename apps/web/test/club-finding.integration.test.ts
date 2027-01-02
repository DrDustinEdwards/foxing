import { createExecutionContext, env } from "cloudflare:test";
import { RouterContextProvider } from "react-router";
import { cloudflareContext } from "../app/context";
import * as clubNew from "../app/routes/club-new";
import type * as W from "@foxing/types";
import { schema } from "@foxing/core";
import { beforeEach, describe, expect, it } from "vitest";
import { api, post, seedChapters, seedRead, setRead } from "./reads-seed";
import { DAY, db, seatOf, seedBook, seedUser, wipe } from "./test-api";

type Club = { club: W.BookClubCard };
type Clubs = { clubs: W.BookClubCard[] };

const club = async (user: string, body: Record<string, unknown>) =>
  (await post<Club>("/clubs", user, body)).body.club.id;
const found = async (search: string, user?: string) =>
  (await api<Clubs>(`/clubs${search}`, { user })).body.clubs.map((c) => c.name);
const started = (userId: string, bookId: string, daysAgo: number) =>
  db()
    .insert(schema.readThroughs)
    .values({ userId, bookId, startedAt: new Date(Date.now() - daysAgo * DAY) });

let thursday: string;
let owls: string;

/** Two listed clubs, each with a second member, and one that is link-only; "Night owls" is reading Dracula. */
beforeEach(async () => {
  await wipe();
  for (const user of ["lead", "ann", "bob", "cy"]) await seedUser(user);
  await seedChapters("emma", 2, { title: "Emma", author: "Jane Austen", epubUrl: "x.epub" });
  await seedChapters("dracula", 2, {
    title: "Dracula",
    author: "Bram Stoker",
    epubUrl: "x.epub",
    subjects: ["horror"],
  });
  thursday = await club("lead", { name: "Thursday readers", genres: ["mystery", "romance"] });
  owls = await club("ann", { name: "Night owls", about: "We read gothic novels after dark." });
  await club("lead", { name: "Gothic secrets", visibility: "private" });
  // A club is listed once a second person is in it.
  for (const listed of [thursday, owls]) await post(`/reads/${listed}/join`, "cy");
  await post(`/clubs/${owls}/reads`, "ann", { bookId: "dracula" });
});

describe("finding a book club", () => {
  it("searches listed clubs by name, about text and the book being read, and narrows by genre", async () => {
    // No account is needed to look.
    expect((await found("")).sort()).toEqual(["Night owls", "Thursday readers"]);
    expect(await found("?q=gothic")).toEqual(["Night owls"]);
    expect(await found("?q=thursday")).toEqual(["Thursday readers"]);
    expect(await found("?q=stoker")).toEqual(["Night owls"]);
    expect(await found("?genre=mystery")).toEqual(["Thursday readers"]);
    expect(await found("?genre=mystery&q=owls")).toEqual([]);
    expect(await found("?genre=poetry")).toEqual([]);
    expect((await api("/clubs?genre=westerns")).status).toBe(422);

    const four = { genres: ["mystery", "romance", "horror", "poetry"] };
    expect(
      (await api(`/clubs/${thursday}`, { method: "PATCH", user: "lead", body: four })).status,
    ).toBe(422);
    const changed = await api<Club>(`/clubs/${thursday}`, {
      method: "PATCH",
      user: "lead",
      body: { genres: ["poetry"] },
    });
    expect(changed.body.club.genres).toEqual(["poetry"]);
    expect(await found("?genre=mystery")).toEqual([]);
  });

  it("lists the club talked in most lately first, counting talk in its reads", async () => {
    await setRead(thursday, { createdAt: new Date(Date.now() - 3 * DAY) });
    await setRead(owls, { createdAt: new Date(Date.now() - 2 * DAY) });
    expect(await found("")).toEqual(["Night owls", "Thursday readers"]);
    const made = await post(`/reads/${thursday}/threads`, "lead", { title: "Hello", body: "Hi." });
    expect(made.status).toBe(201);
    expect(await found("")).toEqual(["Thursday readers", "Night owls"]);
  });

  it("suggests clubs reading a book on the reader's shelf and clubs of people they follow, never one they are in", async () => {
    const forYou = async (user: string) =>
      (await api<W.ForYou<W.BookClubCard>>("/clubs/for-you", { user })).body;
    expect((await api("/clubs/for-you")).status).toBe(401);
    expect(await forYou("bob")).toEqual({ shelf: [], friends: [] });

    await db()
      .insert(schema.userBooks)
      .values({ userId: "bob", bookId: "dracula", status: "want" });
    await db().insert(schema.follows).values({ followerId: "bob", followingId: "lead" });
    const bob = await forYou("bob");
    expect(bob.shelf.map((c) => c.name)).toEqual(["Night owls"]);
    // "Gothic secrets" is lead's too, and link-only: it is never suggested.
    expect(bob.friends.map((c) => [c.name, c.friends.map((f) => f.username)])).toEqual([
      ["Thursday readers", ["lead"]],
    ]);

    await post(`/reads/${owls}/join`, "bob");
    await post(`/reads/${thursday}/join`, "bob");
    expect(await forYou("bob")).toEqual({ shelf: [], friends: [] });
  });
});

describe("finding a read", () => {
  it("searches by the book's title and author, narrows by the book's genre, and suggests the same two ways", async () => {
    const emma = await seedRead("lead", "emma", [null, null], { title: "Slow Austen" });
    const dracula = await seedRead("ann", "dracula", [null, null], {
      title: "October nights",
    });
    const titles = async (search: string) =>
      (await api<W.ReadsPage>(`/reads${search}`)).body.reads.map((r) => r.id);
    expect(await titles("?q=austen")).toEqual([emma]);
    expect(await titles("?q=october")).toEqual([dracula]);
    expect(await titles("?genre=horror")).toEqual([dracula]);
    expect(await titles("?genre=horror&q=austen")).toEqual([]);

    await db()
      .insert(schema.userBooks)
      .values({ userId: "bob", bookId: "emma", status: "reading" });
    await db().insert(schema.follows).values({ followerId: "bob", followingId: "ann" });
    const forYou = (await api<W.ForYou<W.ReadCard>>("/reads/for-you", { user: "bob" })).body;
    expect(forYou.shelf.map((r) => r.id)).toEqual([emma]);
    expect(forYou.friends.map((r) => [r.id, r.friends.map((f) => f.username)])).toEqual([
      [dracula, ["ann"]],
    ]);
  });
});

describe("reading a book together", () => {
  const week = async (user: string) =>
    (await api<W.ReadTogether>("/books/emma/together", { user })).body;
  const together = (user: string) =>
    post<{ id: string; slug: string | null }>("/books/emma/together", user, { timezone: "UTC" });

  it("counts the other readers who started this week, and puts them in one open read", async () => {
    await started("ann", "emma", 1);
    await started("cy", "emma", 6);
    await started("lead", "emma", 9);
    await started("bob", "emma", 0);
    expect(await week("bob")).toEqual({ started: 2, read: null, mine: false });
    expect((await api("/books/emma/together")).status).toBe(401);

    const made = await together("bob");
    expect(made.status).toBe(200);
    const page = (await api<W.ReadPage>(`/reads/${made.body.id}`, { user: "ann" })).body;
    expect(page.read).toMatchObject({
      title: "Emma, read together",
      visibility: "public",
      selfPaced: true,
      price: null,
      canJoin: true,
    });
    expect(await week("bob")).toMatchObject({ mine: true, read: { id: made.body.id } });
    expect(await week("ann")).toMatchObject({ mine: false, read: { id: made.body.id } });

    // The next reader takes a seat in the same read, and asking twice changes nothing.
    expect((await together("ann")).body.id).toBe(made.body.id);
    expect((await together("ann")).body.id).toBe(made.body.id);
    expect((await seatOf(made.body.id, "ann"))?.status).toBe("active");
    expect((await api<W.ReadsPage>("/reads?q=emma")).body.reads).toHaveLength(1);

    // A book with no chapters to read refuses, and leaves no draft behind.
    await seedBook("blank", { title: "Blank" });
    const before = (await db().select().from(schema.clubs)).length;
    expect((await post("/books/blank/together", "cy", { timezone: "UTC" })).status).toBe(422);
    expect(await db().select().from(schema.clubs)).toHaveLength(before);

    // A read from an earlier week is not this week's: the next reader opens a new one.
    await setRead(made.body.id, { createdAt: new Date(Date.now() - 8 * DAY) });
    expect((await week("cy")).read).toBeNull();
    expect((await together("cy")).body.id).not.toBe(made.body.id);
  });
});

it("a visitor can open Start a club, with the first book already chosen", async () => {
  const open = async (search: string) => {
    const context = new RouterContextProvider();
    context.set(cloudflareContext, { env, ctx: createExecutionContext() } as never);
    const request = new Request(`https://foxing.test/clubs/new${search}`);
    return (await clubNew.loader({ context, request, params: {} } as never)).data;
  };
  expect(await open("?book=book-emma")).toEqual({
    signedIn: false,
    book: { id: "emma", slug: "book-emma", title: "Emma", author: "Jane Austen" },
  });
  expect(await open("?book=nothing-here")).toEqual({ signedIn: false, book: null });
});
