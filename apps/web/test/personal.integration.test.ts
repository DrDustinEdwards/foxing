import { currentGoalPeriod, goalIsCurrent } from "@foxing/client";
import { schema, views } from "@foxing/core";
import type { GoalWithProgress } from "@foxing/types";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedBook, seedUser, testApi, db, wipe } from "./test-api";

const api = testApi();

const call = (
  path: string,
  user: string,
  req?: Omit<NonNullable<Parameters<typeof callApi>[2]>, "user">,
) => callApi(api, path, { ...req, user });

beforeEach(async () => {
  await wipe();
  await seedUser("reader");
});

describe("reading goal edit", () => {
  it("retargets a goal the caller owns and reflects it", async () => {
    const created = await call("/goals", "reader", {
      method: "POST",
      body: { type: "books", target: 12, periodType: "year", year: 2026 },
    });
    expect(created.status).toBe(201);
    const { goal } = (await created.json()) as { goal: { id: string } };

    const patched = await call(`/goals/${goal.id}`, "reader", {
      method: "PATCH",
      body: { target: 24 },
    });
    expect(patched.status).toBe(200);
    const [row] = await db()
      .select({ target: schema.readingGoals.target })
      .from(schema.readingGoals)
      .where(eq(schema.readingGoals.id, goal.id));
    expect(row?.target).toBe(24);
  });

  it("counts a book finished in the week the apps save a weekly goal under, at the turn of the year", async () => {
    // Monday 31 December 2029 is in ISO week 1 of 2030: the apps and the server must agree on that.
    const now = new Date(Date.UTC(2029, 11, 31, 12));
    const period = currentGoalPeriod("week", now);
    expect(period).toEqual({ year: 2030, week: 1 });
    const body = { type: "books", target: 1, periodType: "week", ...period };
    expect((await call("/goals", "reader", { method: "POST", body })).status).toBe(201);
    await seedBook("b-week");
    const finished = (id: string, at: Date) =>
      db()
        .insert(schema.readThroughs)
        .values({ id, userId: "reader", bookId: "b-week", startedAt: at, finishedAt: at });
    await finished("that-week", now);
    await finished("week-before", new Date(Date.UTC(2029, 11, 30, 12)));
    await finished("week-after", new Date(Date.UTC(2030, 0, 7, 12)));

    const { goals } = (await (await call("/goals", "reader")).json()) as {
      goals: GoalWithProgress[];
    };
    expect(goals).toMatchObject([{ goal: { year: 2030, week: 1 }, progress: 1 }]);
    expect(goalIsCurrent(goals[0].goal, now)).toBe(true);
  });

  it("keeps one goal to a period: setting it again retargets it", async () => {
    const set = async (body: Record<string, unknown>) => {
      const res = await call("/goals", "reader", { method: "POST", body });
      expect(res.status).toBe(201);
      return ((await res.json()) as { goal: { id: string } }).goal.id;
    };
    const year = await set({ type: "books", target: 12, periodType: "year", year: 2026 });
    // A month sent with a yearly goal is not part of its period.
    expect(await set({ type: "books", target: 20, periodType: "year", year: 2026, month: 3 })).toBe(
      year,
    );
    const march = { type: "books", periodType: "month", year: 2026, month: 3 };
    const month = await set({ ...march, target: 2 });
    expect(await set({ ...march, target: 3 })).toBe(month);
    const rows = await db().select().from(schema.readingGoals);
    expect(rows.map((r) => [r.periodType, r.month, r.target]).sort()).toEqual([
      ["month", 3, 3],
      ["year", null, 20],
    ]);
  });

  it("will not retarget a goal owned by someone else", async () => {
    await seedUser("other");
    const created = await call("/goals", "other", {
      method: "POST",
      body: { type: "books", target: 5, periodType: "year", year: 2026 },
    });
    const { goal } = (await created.json()) as { goal: { id: string } };

    const res = await call(`/goals/${goal.id}`, "reader", {
      method: "PATCH",
      body: { target: 99 },
    });
    expect(res.status).toBe(404);
    const [row] = await db().select().from(schema.readingGoals);
    expect(row.target).toBe(5);
  });
});

it("a reader's year names their most highlighted book to them alone, and a saved word names its book", async () => {
  await seedBook("emma", { title: "Emma" });
  await seedBook("persuasion", { title: "Persuasion" });
  const at = new Date(Date.UTC(2026, 5, 1));
  await db()
    .insert(schema.annotations)
    .values(
      ["emma", "persuasion", "persuasion"].map((bookId, i) => ({
        id: `h${i}`,
        userId: "reader",
        bookId,
        type: "highlight",
        selectedText: "x",
        createdAt: at,
        updatedAt: at,
      })),
    );
  const year = (viewer: string | null) => views.recap(db(), { username: "reader" }, 2026, viewer);
  expect((await year("reader"))?.mostHighlighted).toMatchObject({ title: "Persuasion", count: 2 });
  expect((await year(null))?.mostHighlighted).toBeNull();

  await db().insert(schema.vocabulary).values({
    userId: "reader",
    bookId: "emma",
    word: "valetudinarian",
    definition: "d",
    lookedUpAt: at,
    createdAt: at,
  });
  const words = (await (await call("/vocabulary", "reader")).json()) as {
    words: { bookTitle: string }[];
  };
  expect(words.words[0].bookTitle).toBe("Emma");
});

it("a shelf says which of its books Foxing has the text of", async () => {
  await seedBook("here", { epubUrl: "books/here.epub" });
  await seedBook("listed");
  for (const id of ["here", "listed"])
    await call(`/library/${id}`, "reader", { method: "PUT", body: { status: "want" } });
  const { books: shelf } = await views.library(db(), "reader", { status: "want" });
  expect(Object.fromEntries(shelf.map((b) => [b.bookId, b.readable]))).toEqual({
    here: true,
    listed: false,
  });
});
