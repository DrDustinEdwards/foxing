// What the writers' tests are set up with: an adult writer who can be paid, a release on their page, and a reader who buys it.
import { env } from "cloudflare:test";
import { canOpenBookFile, schema } from "@foxing/core";
import type { MyWriterPage, ReleasePage, WriterPage } from "@foxing/types";
import { expect } from "vitest";
import { adult, DAY, db, type Fake, fakeStripe, json, paid, post, sweep } from "./money";
import { callApi } from "./test-api";

export let f: Fake;
export const as = (user: string | undefined, path: string, method = "GET", body?: unknown) =>
  callApi(f.api, path, { method, user, body });
const PAGE = {
  about: "Sea stories.",
  adultsOnly: false,
  isOpen: true,
  price: { cents: 500 },
};
export const setPage = (over: object = {}, user = "ada") =>
  as(user, "/writers/me", "PUT", { ...PAGE, ...over });

/** An adult writer who can be paid, with an open page and a membership. */
export async function writer(id = "ada", over: object = {}) {
  await adult(id);
  await db()
    .insert(schema.leaderAccounts)
    .values({
      userId: id,
      stripeAccountId: `acct_${id}`,
      status: "enabled",
      payoutsEnabled: true,
      currency: "usd",
    });
  const res = await setPage(over, id);
  expect(res.status).toBe(200);
  return (await json<MyWriterPage>(res)).page!.id;
}

/** A release with this many ready chapters, said not to be in KDP Select. */
export async function release(chapters = 3, user = "ada", title = "The Salt Road") {
  const rights = { basis: "own_work", statement: "I wrote it." };
  const made = await as(user, "/releases", "POST", {
    title,
    author: "Ada",
    language: "en",
    aiAllowed: false,
    rights,
  });
  const { book } = (await json<{ release: ReleasePage }>(made)).release;
  const ids: string[] = [];
  for (let i = 1; i <= chapters; i++) {
    const res = await as(user, `/releases/${book.id}/chapters`, "POST", {
      title: `Chapter ${i}`,
      format: "markdown",
      content: `Words of chapter ${i}.`,
      status: "ready",
    });
    ids.push((await json<{ chapter: { id: string } }>(res)).chapter.id);
  }
  await as(user, `/releases/${book.id}`, "PATCH", { notInSelect: true });
  return { ...book, ids };
}

export const putOn = (
  book: { id: string; ids: string[] },
  over: object = {},
  days: (number | null)[] = book.ids.map(() => 0),
  user = "ada",
) =>
  as(user, `/releases/${book.id}/page`, "PUT", {
    freeChapters: 1,
    freeAfterDays: null,
    priceCents: null,
    chapters: book.ids.map((chapterId, i) => ({
      chapterId,
      opensAt: days[i] === null ? null : Date.now() + days[i]! * DAY,
    })),
    ...over,
  });

export const opens = (
  viewer: string | null,
  book: { slug: string; ids: string[] },
  at = Date.now() + 1000,
) =>
  Promise.all(
    book.ids.map((id) => canOpenBookFile(db(), viewer, book.slug, `ch-${id}.xhtml`, new Date(at))),
  );
export const pageOf = async (viewer?: string, name = "ada") => {
  const res = await as(viewer, `/writers/${name}`);
  return res.ok ? json<WriterPage>(res) : null;
};

/** A new Stripe and empty tables of the writers' own, before each test. */
export async function freshWriters() {
  for (const t of [schema.reports, schema.blocks, schema.follows, schema.writerRecommendations])
    await db().delete(t);
  f = fakeStripe();
  // One writer does more than a minute's writes across these tests; without a counter every one passes.
  const { fetch } = f.api;
  f.api.fetch = (req) => fetch(req, { ...env, RATE_LIMITER: undefined } as never);
}

export const buy = (user: string, book: { id: string }) =>
  post(f, `/releases/${book.id}/checkout`, user);
/** The writer's finished book at $4.99, its first chapter free and the rest for members, bought by `user`. */
export async function bought(user = "ann") {
  await writer();
  const book = await release();
  expect((await putOn(book, { priceCents: 499 })).status).toBe(200);
  await adult(user);
  const { orderId } = await json<{ orderId: string }>(await buy(user, book));
  await paid(f, orderId);
  await sweep(f);
  return { book, orderId };
}

/** A club's schedule for the book, with every chapter's day already past. */
export const openEveryChapter = (clubId: string, book: { ids: string[] }) =>
  db()
    .insert(schema.readChapters)
    .values(
      book.ids.map((chapterId, position) => ({
        clubId,
        chapterId,
        position,
        opensAt: new Date(Date.now() - 1000),
      })),
    );
