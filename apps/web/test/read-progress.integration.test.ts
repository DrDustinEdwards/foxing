import { schema } from "@foxing/core";
import type { ReadPeoplePage, ReadRatings, ReadSeatPage } from "@foxing/types";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { markChapter, seedPeople, seedRelease } from "./read-fixture";
import { callApi, testApi, db, json } from "./test-api";

const served = testApi();
const call = (path: string, init: Parameters<typeof callApi>[2] = {}) =>
  callApi(served, path, init);
const page = async (user: string) => json<ReadSeatPage>(await call("/reads/read", { user }));
const ratings = async (user: string, show = "") =>
  json<ReadRatings>(await call(`/reads/read/ratings${show}`, { user }));
const rate = (user: string, ratingHalf: number, share: boolean) =>
  call("/reads/read/rating", { method: "PUT", user, body: { ratingHalf, share } });

let ids: string[];

/** Chapter 1 open. Reader has finished it and written in its talk; slow has not; quiet finished it and keeps their progress private. */
beforeEach(async () => {
  await seedPeople(["writer", "co", "reader", "slow", "quiet", "stranger"]);
  ids = await seedRelease([{ userId: "reader" }, { userId: "slow" }, { userId: "quiet" }]);
  await markChapter("reader", ids[0]);
  await markChapter("quiet", ids[0]);
  await db()
    .update(schema.profiles)
    .set({ visibility: { progress: "private" } })
    .where(eq(schema.profiles.id, "quiet"));
  const chapter = await json<{ thread: { thread: { id: string } } }>(
    await call(`/reads/read/chapters/${ids[0]}`, { user: "reader" }),
  );
  for (const content of ["The door!", "And the key."])
    await call(`/threads/${chapter.thread.thread.id}/posts`, {
      method: "POST",
      user: "reader",
      body: { content },
    });
});

describe("what a read's people see of each other's reading", () => {
  it("counts who finished each chapter, and the talk waiting behind one the viewer has not finished", async () => {
    const slow = (await page("slow")).chapters[0];
    expect(slow).toMatchObject({ finishedCount: 2, waiting: 2 });
    const reader = (await page("reader")).chapters[0];
    expect(reader).toMatchObject({ finishedCount: 2, waiting: 0 });
    // A chapter nobody has talked in has nothing waiting.
    expect((await page("slow")).chapters[1]).toMatchObject({ finishedCount: 0, waiting: 0 });
  });

  it("shows a reader's place only if they share their progress, and always their own", async () => {
    const people = async (user: string) =>
      new Map(
        (await json<ReadPeoplePage>(await call("/reads/read/people", { user }))).people.map((p) => [
          p.userId,
          p.progress,
        ]),
      );
    const seen = await people("slow");
    expect(seen.get("reader")).toEqual({ finished: 1, of: 3, stopped: false, again: false });
    expect(seen.get("slow")).toEqual({ finished: 0, of: 3, stopped: false, again: false });
    expect(seen.get("quiet")).toBeUndefined();
    expect((await people("quiet")).get("quiet")).toMatchObject({ finished: 1 });

    await db()
      .insert(schema.userBooks)
      .values({ userId: "reader", bookId: "rel", status: "abandoned" });
    await db()
      .update(schema.readThroughs)
      .set({ finishedAt: new Date() })
      .where(eq(schema.readThroughs.userId, "reader"));
    await db()
      .insert(schema.readThroughs)
      .values({ userId: "reader", bookId: "rel", startedAt: new Date() });
    expect((await people("slow")).get("reader")).toMatchObject({ stopped: true, again: true });
  });

  it("keeps shared ratings covered until the viewer has finished the book, or asks", async () => {
    expect((await rate("stranger", 8, true)).status).toBe(403);
    expect((await rate("reader", 11, true)).status).toBe(422);
    expect((await rate("reader", 8, true)).status).toBe(204);
    expect((await rate("quiet", 6, false)).status).toBe(204);
    expect(await ratings("reader")).toMatchObject({ mine: 8, shared: true, count: 1, open: null });
    expect(await ratings("quiet")).toMatchObject({ mine: 6, shared: false, count: 1 });
    // Slow has not finished: a count, and the rest only on asking.
    expect(await ratings("slow")).toEqual({
      mine: null,
      shared: false,
      finished: false,
      count: 1,
      open: null,
    });
    const asked = await ratings("slow", "?show=1");
    expect(asked.open).toMatchObject({ averageHalf: 8 });
    expect(asked.open!.ratings.map((r) => [r.person?.username, r.ratingHalf])).toEqual([
      ["reader", 8],
    ]);

    // Finishing every chapter opens them; a second rating replaces the first, and taking it back hides it again.
    await markChapter("reader", ids[1]);
    await markChapter("reader", ids[2]);
    await rate("quiet", 6, true);
    const done = await ratings("reader");
    expect(done).toMatchObject({ finished: true, count: 2 });
    expect(done.open).toMatchObject({ averageHalf: 7 });
    await rate("reader", 9, false);
    expect(await ratings("reader")).toMatchObject({ mine: 9, shared: false, count: 1 });
    expect(await db().select().from(schema.diaryEntries)).toHaveLength(2);
  });
});
