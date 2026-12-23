import { env } from "cloudflare:test";
import { createDb, schema, views } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedBook, seedUser, testApi } from "./test-api";

// Personal surfaces. The goal-edit contract drives the API directly (x-test-user stands
// in for the Better Auth session the Worker injects). The visible /diary, /goals, and
// /year UI are covered by the Playwright authed spec with the real login fixture.

const api = testApi();

const call = (
  path: string,
  user: string,
  req?: Omit<NonNullable<Parameters<typeof callApi>[2]>, "user">,
) => callApi(api, path, { ...req, user });

describe("reading goal edit", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(schema.readingGoals);
    await db.delete(schema.profiles);
    await db.delete(schema.user);
    await seedUser("reader");
  });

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

    const db = createDb(env.DB);
    const [row] = await db
      .select({ target: schema.readingGoals.target })
      .from(schema.readingGoals)
      .where(eq(schema.readingGoals.id, goal.id));
    expect(row?.target).toBe(24);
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
  });
});

it("a reader's year names their most highlighted book to them alone, and a saved word names its book", async () => {
  const db = createDb(env.DB);
  for (const t of [schema.annotations, schema.vocabulary, schema.books, schema.user])
    await db.delete(t);
  await seedUser("reader");
  await seedBook("emma", { title: "Emma" });
  await seedBook("persuasion", { title: "Persuasion" });
  const at = new Date(Date.UTC(2026, 5, 1));
  await db.insert(schema.annotations).values(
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
  const year = (viewer: string | null) => views.recap(db, { username: "reader" }, 2026, viewer);
  expect((await year("reader"))?.mostHighlighted).toMatchObject({ title: "Persuasion", count: 2 });
  expect((await year(null))?.mostHighlighted).toBeNull();

  await db.insert(schema.vocabulary).values({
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
  const db = createDb(env.DB);
  for (const t of [schema.books, schema.user]) await db.delete(t);
  await seedUser("reader");
  await seedBook("here", { epubUrl: "books/here.epub" });
  await seedBook("listed");
  for (const id of ["here", "listed"])
    await call(`/library/${id}`, "reader", { method: "PUT", body: { status: "want" } });
  const shelf = await views.library(db, "reader");
  expect(Object.fromEntries(shelf.map((b) => [b.bookId, b.readable]))).toEqual({
    here: true,
    listed: false,
  });
});
