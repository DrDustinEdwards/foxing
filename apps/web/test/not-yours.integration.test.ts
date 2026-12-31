import { schema } from "@foxing/core";
import { beforeEach, describe, expect, it } from "vitest";
import { api } from "./reads-seed";
import { db, seedBook, seedUser, wipe } from "./test-api";

// Routes that remove or change a row "of the caller": each is tried by another reader, who must change nothing, and then by its owner.
const send = (method: string, path: string, user?: string, body?: unknown) =>
  api<Record<string, unknown>>(path, { method, user, body });

beforeEach(async () => {
  await wipe();
  for (const id of ["ann", "bob"]) await seedUser(id);
  await seedBook("b1");
});

describe("what is only its owner's to remove", () => {
  it("a book on the shelves: DELETE /library/:bookId takes it off the caller's shelves alone", async () => {
    for (const user of ["ann", "bob"])
      expect((await send("PUT", "/library/b1", user, { status: "want" })).status).toBe(200);
    const shelved = async () =>
      (await db().select().from(schema.userBooks)).map((row) => row.userId).sort();

    expect((await send("DELETE", "/library/b1")).status).toBe(401);
    expect(await shelved()).toEqual(["ann", "bob"]);
    expect((await send("DELETE", "/library/b1", "bob")).body).toEqual({ ok: true });
    expect(await shelved()).toEqual(["ann"]);
    // Nothing left of Bob's to remove, and Ann's is untouched.
    expect((await send("DELETE", "/library/b1", "bob")).body).toEqual({ ok: false });
    expect(await shelved()).toEqual(["ann"]);
  });

  it("a book taken off the shelves takes its reads and what the profile says of them, and nobody else's", async () => {
    for (const user of ["ann", "bob"])
      for (const status of ["reading", "finished"])
        expect((await send("PUT", "/library/b1", user, { status })).status).toBe(200);
    const whose = async (table: typeof schema.readThroughs | typeof schema.activityEvents) =>
      [...new Set((await db().select().from(table)).map((row) => row.userId))].sort();
    expect(await whose(schema.readThroughs)).toEqual(["ann", "bob"]);
    expect(await whose(schema.activityEvents)).toEqual(["ann", "bob"]);
    const note = { id: "n1", type: "note", bookId: "b1", body: "Mine." };
    expect((await send("POST", "/annotations", "bob", note)).status).toBe(201);
    const entry = { bookId: "b1", ratingHalf: 8 };
    expect((await send("POST", "/diary", "bob", entry)).status).toBe(201);

    expect((await send("DELETE", "/library/b1", "bob")).body).toEqual({ ok: true });
    expect(await whose(schema.readThroughs)).toEqual(["ann"]);
    expect(await whose(schema.activityEvents)).toEqual(["ann"]);
    // What he wrote of it stays, stars and all.
    expect(await db().select().from(schema.annotations)).toMatchObject([{ body: "Mine." }]);
    expect(await db().select().from(schema.diaryEntries)).toMatchObject([{ ratingHalf: 8 }]);
  });

  it("a book on a shelf the reader made: DELETE /shelves/:id/books/:bookId", async () => {
    const made = await send("POST", "/shelves", "ann", { name: "Winter" });
    const { id } = made.body.shelf as { id: string };
    expect((await send("POST", `/shelves/${id}/books`, "ann", { bookId: "b1" })).status).toBe(201);
    const onShelf = () => db().select().from(schema.customShelfBooks);
    const path = `/shelves/${id}/books/b1`;

    expect((await send("DELETE", path)).status).toBe(401);
    expect((await send("DELETE", path, "bob")).status).toBe(404);
    expect(await onShelf()).toHaveLength(1);
    expect((await send("DELETE", path, "ann")).status).toBe(200);
    expect(await onShelf()).toEqual([]);
  });

  it("a saved word: PATCH /vocabulary/:id marks only the caller's own", async () => {
    await db().insert(schema.vocabulary).values({
      id: "w1",
      userId: "ann",
      word: "foxing",
      definition: "Brown spots on old paper.",
      lookedUpAt: new Date(),
    });
    const mastered = async () => (await db().select().from(schema.vocabulary))[0].mastered;
    const body = { mastered: true };

    expect((await send("PATCH", "/vocabulary/w1", undefined, body)).status).toBe(401);
    expect((await send("PATCH", "/vocabulary/w1", "bob", body)).status).toBe(404);
    expect(await mastered()).toBe(false);
    expect((await send("PATCH", "/vocabulary/w1", "ann", { mastered: "yes" })).status).toBe(422);
    const done = await send("PATCH", "/vocabulary/w1", "ann", body);
    expect(done.body.entry).toMatchObject({ id: "w1", mastered: true });
    // Bob's own list does not show Ann's word.
    expect((await send("GET", "/vocabulary", "bob")).body).toEqual({ words: [] });
  });

  it("a saved word: DELETE /vocabulary/:id removes only the caller's own", async () => {
    const word = { word: "foxing", definition: "Brown spots.", lookedUpAt: new Date() };
    await db()
      .insert(schema.vocabulary)
      .values([
        { ...word, id: "w1", userId: "ann" },
        { ...word, id: "w2", userId: "ann" },
      ]);
    const left = async () => (await db().select().from(schema.vocabulary)).map((w) => w.id).sort();

    expect((await send("DELETE", "/vocabulary/w1")).status).toBe(401);
    expect((await send("DELETE", "/vocabulary/w1", "bob")).status).toBe(404);
    expect(await left()).toEqual(["w1", "w2"]);
    expect((await send("DELETE", "/vocabulary/w1", "ann")).status).toBe(200);
    expect(await left()).toEqual(["w2"]);
    expect((await send("DELETE", "/vocabulary/w1", "ann")).status).toBe(404);
  });

  it("a close friend: DELETE /close-friends/:userId drops the caller's own pick, never the other way round", async () => {
    await seedUser("cy");
    expect((await send("PUT", "/close-friends/cy", "ann")).status).toBe(201);
    expect((await send("PUT", "/close-friends/ann", "cy")).status).toBe(201);
    const picks = async () =>
      (await db().select().from(schema.closeFriends))
        .map((r) => `${r.userId}>${r.friendId}`)
        .sort();

    expect((await send("DELETE", "/close-friends/cy")).status).toBe(401);
    // Bob has no such pick, and naming Ann's friend removes nothing of Ann's.
    expect((await send("DELETE", "/close-friends/cy", "bob")).status).toBe(200);
    expect(await picks()).toEqual(["ann>cy", "cy>ann"]);
    // Cy cannot take themself off Ann's list by naming Ann: that removes Cy's own pick of Ann.
    expect((await send("DELETE", "/close-friends/ann", "cy")).status).toBe(200);
    expect(await picks()).toEqual(["ann>cy"]);
    expect((await send("DELETE", "/close-friends/cy", "ann")).status).toBe(200);
    expect(await picks()).toEqual([]);
  });

  it("a book on a list: DELETE /lists/:id/books/:bookId", async () => {
    const made = await send("POST", "/lists", "ann", { title: "Sea stories", isPublic: true });
    const { id } = made.body.list as { id: string };
    expect((await send("PUT", `/lists/${id}/books`, "ann", { bookId: "b1" })).status).toBe(201);
    const onList = () => db().select().from(schema.readingListBooks);
    const path = `/lists/${id}/books/b1`;

    expect((await send("DELETE", path)).status).toBe(401);
    // Bob can read the public list and still cannot change it.
    expect((await send("GET", `/lists/${id}`, "bob")).status).toBe(200);
    expect((await send("DELETE", path, "bob")).status).toBe(403);
    expect((await send("DELETE", "/lists/no-such-list/books/b1", "ann")).status).toBe(404);
    expect(await onList()).toHaveLength(1);
    expect((await send("DELETE", path, "ann")).status).toBe(200);
    expect(await onList()).toEqual([]);
  });
});

// Each answers the caller's own rows, so each needs a caller.
describe("a reader's own pages", () => {
  it.each(["/library/statuses", "/streaks/me", "/me/onboarding"])(
    "%s answers a reader and refuses a visitor",
    async (path) => {
      expect((await send("GET", path)).status).toBe(401);
      expect((await send("GET", path, "ann")).status).toBe(200);
    },
  );

  it("/library/statuses names the caller's books only", async () => {
    await send("PUT", "/library/b1", "ann", { status: "want" });
    expect(JSON.stringify((await send("GET", "/library/statuses", "ann")).body)).toContain("b1");
    expect(JSON.stringify((await send("GET", "/library/statuses", "bob")).body)).not.toContain(
      "b1",
    );
  });
});
