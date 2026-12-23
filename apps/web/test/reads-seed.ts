import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import type { BookClubCard, BookClubMemberPage } from "@foxing/types";
import { expect } from "vitest";
import { callApi, DAY, db, type Req, seedBook, seedUser, testApi } from "./test-api";

/** One API call and its JSON body. */
export async function api<T = Record<string, never>>(path: string, req: Req = {}) {
  const res = await callApi(testApi(), path, req);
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
  for (const user of members)
    expect((await post(`/join/${page.body.leading?.joinCode}`, user)).status).toBe(201);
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
  const scheduled = await api(`/reads/${id}/schedule`, {
    method: "PUT",
    user: leader,
    body: {
      chapters: opens.map((days, i) => ({
        chapterId: `${bookId}-${i + 1}`,
        opensAt: days === null ? null : now + days * DAY,
      })),
    },
  });
  expect(scheduled.status).toBe(200);
  if (publish) expect((await post(`/reads/${id}/publish`, leader)).status).toBe(200);
  return id;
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
