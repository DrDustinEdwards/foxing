import { env } from "cloudflare:test";
import { createDb, schema } from "@foxing/core";
import { and, eq } from "drizzle-orm";
import type { BookClubCard, BookClubMemberPage } from "@foxing/types";
import { seedBook, seedUser, testApi } from "./test-api";

export const db = () => createDb(env.DB);
export const DAY = 86_400_000;

type Req = { method?: string; user?: string; body?: unknown };

/** One API call and its JSON body. No rate limiter is bound: a suite makes one person's writes by the hundred. */
export async function api<T = Record<string, never>>(path: string, req: Req = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (req.user) headers["x-test-user"] = req.user;
  const res = await testApi().fetch(
    new Request(`https://test.local${path}`, {
      method: req.method ?? "GET",
      headers,
      body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
    }),
    { ...env, RATE_LIMITER: undefined } as never,
  );
  const text = await res.text();
  let body = {} as T & { code?: string };
  try {
    body = JSON.parse(text);
  } catch {
    // not JSON: a CSV, or no body
  }
  return { status: res.status, body, text };
}

export const post = <T = Record<string, never>>(path: string, user: string, body?: unknown) =>
  api<T>(path, { method: "POST", user, body });

/** A book club that "lead" started and these people joined by its link. */
export async function seedClub(...members: string[]): Promise<string> {
  for (const id of ["lead", ...members]) await seedUser(id);
  const made = await post<{ club: BookClubCard }>("/clubs", "lead", { name: "Thursday readers" });
  const { id } = made.body.club;
  const page = await api<BookClubMemberPage>(`/clubs/${id}`, { user: "lead" });
  for (const user of members) await post(`/join/${page.body.leading?.joinCode}`, user);
  return id;
}

/** A book with `n` chapters, ids `<bookId>-1` onward. */
export async function seedChapters(
  bookId: string,
  n: number,
  book: Partial<typeof schema.books.$inferInsert> = {},
) {
  await seedBook(bookId, book);
  const ids = Array.from({ length: n }, (_, i) => `${bookId}-${i + 1}`);
  await db()
    .insert(schema.bookChapters)
    .values(
      ids.map((id, position) => ({
        id,
        bookId,
        position,
        title: `Chapter ${position + 1}`,
        href: `ch-${id}.xhtml`,
      })),
    );
  return ids;
}

type ReadBody = { read: { id: string; state: string; slug: string } };

/**
 * A published read of `bookId` led by `leader`: each chapter opens `opens[i]` days from now (null: no date). `fields` are the
 * read's own.
 */
export async function seedRead(
  leader: string,
  bookId: string,
  opens: (number | null)[],
  fields: Record<string, unknown> = {},
  publish = true,
) {
  const made = await post<ReadBody>("/reads", leader, {
    title: `Read of ${bookId}`,
    timezone: "UTC",
    bookId,
    ...fields,
  });
  const id = made.body.read.id;
  const now = Date.now();
  await api(`/reads/${id}/schedule`, {
    method: "PUT",
    user: leader,
    body: {
      chapters: opens.map((days, i) => ({
        chapterId: `${bookId}-${i + 1}`,
        opensAt: days === null ? null : now + days * DAY,
      })),
    },
  });
  if (publish) await post(`/reads/${id}/publish`, leader);
  return id;
}

export async function seatOf(readId: string, userId: string) {
  const [row] = await db()
    .select()
    .from(schema.clubMembers)
    .where(and(eq(schema.clubMembers.clubId, readId), eq(schema.clubMembers.userId, userId)));
  return row ?? null;
}

/** Writes a seat straight to the table: the states only a payment makes. */
export async function setSeat(
  readId: string,
  userId: string,
  values: Partial<typeof schema.clubMembers.$inferInsert>,
) {
  await db()
    .insert(schema.clubMembers)
    .values({ clubId: readId, userId, ...values })
    .onConflictDoUpdate({
      target: [schema.clubMembers.clubId, schema.clubMembers.userId],
      set: values,
    });
}

export const setRead = (readId: string, values: Partial<typeof schema.clubs.$inferInsert>) =>
  db().update(schema.clubs).set(values).where(eq(schema.clubs.id, readId));

export async function wipe() {
  for (const t of [
    schema.readerChapters,
    schema.readThroughs,
    schema.readChapters,
    schema.clubPosts,
    schema.clubThreads,
    schema.clubMembers,
    schema.clubs,
    schema.bookChapters,
    schema.books,
    schema.blocks,
    schema.notifications,
    schema.activityEvents,
    schema.adminAuditLog,
    schema.profiles,
    schema.user,
  ]) {
    await db().delete(t);
  }
}
