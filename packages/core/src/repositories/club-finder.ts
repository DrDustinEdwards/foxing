// Finding a book club or a read to join: search, a genre, "for you", and the readers who started a book this week. Every query here
// finds only what anyone may be shown in a list: public, published, not canceled, not closed, and never a book's forum.
import { likeContains } from "@dustinedwards/site-runtime/d1";
import { and, desc, eq, gte, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Db } from "../db";
import { SEATED } from "../domain/membership";
import { books, clubMembers, clubs, follows, readThroughs, userBooks } from "../schema";
import type { Club } from "./clubs";

export interface FindQuery {
  q?: string;
  genre?: string;
}

const SHOWN = 50;
const WEEK_MS = 7 * 86_400_000;

const listed = and(
  eq(clubs.visibility, "public"),
  isNotNull(clubs.publishedAt),
  isNull(clubs.cancelledAt),
  isNull(clubs.deletedAt),
  eq(clubs.isForum, false),
  eq(clubs.isWriter, false),
);
const kinds = {
  club: and(isNull(clubs.currentBookId), isNull(clubs.clubId)),
  read: and(isNotNull(clubs.currentBookId), isNull(clubs.clubId)),
};
export type FindKind = keyof typeof kinds;

/** The books whose title or author holds the words. */
export const booksLike = (db: Db, q: string) =>
  db
    .select({ id: books.id })
    .from(books)
    .where(or(likeContains(books.title, q), likeContains(books.author, q)));

/** The books of one genre: `books.subjects` holds the genre slugs. */
export const booksOfGenre = (db: Db, genre: string) =>
  db
    .select({ id: books.id })
    .from(books)
    .where(sql`exists (select 1 from json_each(${books.subjects}) where value = ${genre})`);

// The newest post in the club or in any of its reads. A club nobody has written in yet sorts by the day it was made.
const lastTalk = sql<number>`coalesce((
  select max(p.created_at) from club_posts p
  join club_threads t on t.id = p.thread_id
  join clubs r on r.id = t.club_id
  where (r.id = "clubs"."id" or r.club_id = "clubs"."id") and p.held_at is null
), "clubs"."created_at")`;

/** Public book clubs, the one talked in most lately first. The words match its name, its about text, or a book it is reading. */
export function findClubs(db: Db, { q, genre }: FindQuery): Promise<Club[]> {
  const reads = alias(clubs, "reads");
  return db
    .select()
    .from(clubs)
    .where(
      and(
        listed,
        kinds.club,
        q
          ? or(
              likeContains(clubs.name, q),
              likeContains(clubs.description, q),
              inArray(
                clubs.id,
                db
                  .select({ id: reads.clubId })
                  .from(reads)
                  .where(
                    and(isNotNull(reads.clubId), inArray(reads.currentBookId, booksLike(db, q))),
                  ),
              ),
            )
          : undefined,
        genre
          ? sql`exists (select 1 from json_each("clubs"."genre_tags") where value = ${genre})`
          : undefined,
      ),
    )
    .orderBy(desc(lastTalk), desc(clubs.id))
    .limit(SHOWN);
}

const rowsById = async (db: Db, ids: string[], kind: FindKind): Promise<Club[]> => {
  if (ids.length === 0) return [];
  const rows = await db
    .select()
    .from(clubs)
    .where(and(inArray(clubs.id, ids), listed, kinds[kind]));
  const at = new Map(ids.map((id, i) => [id, i]));
  return rows.sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
};

/** Every club and read the person has a row in, whatever its status: none of them is suggested again. */
async function heldIds(db: Db, userId: string): Promise<Set<string>> {
  const rows = await db
    .select({ id: clubMembers.clubId })
    .from(clubMembers)
    .where(eq(clubMembers.userId, userId));
  return new Set(rows.map((r) => r.id));
}

/**
 * Clubs (or reads) reading a book on the person's shelf, newest first. For a club the rows are the clubs whose reads hold such a
 * book, and `bookIds` lets the caller keep only those still reading it.
 */
export async function onShelf(
  db: Db,
  userId: string,
  kind: FindKind,
  limit: number,
): Promise<{ rows: Club[]; bookIds: Set<string> }> {
  const [held, reads] = await Promise.all([
    heldIds(db, userId),
    db
      .select({ id: clubs.id, clubId: clubs.clubId, bookId: clubs.currentBookId })
      .from(clubs)
      .where(
        and(
          listed,
          isNull(clubs.finishedAt),
          kind === "club" ? isNotNull(clubs.clubId) : isNull(clubs.clubId),
          inArray(
            clubs.currentBookId,
            db.select({ id: userBooks.bookId }).from(userBooks).where(eq(userBooks.userId, userId)),
          ),
        ),
      )
      .orderBy(desc(clubs.createdAt))
      .limit(SHOWN),
  ]);
  const open = reads.filter((r) => !held.has(r.id) && !(r.clubId && held.has(r.clubId)));
  const ids = [...new Set(open.map((r) => (kind === "club" ? r.clubId : r.id) ?? ""))];
  return {
    rows: await rowsById(db, ids.slice(0, limit), kind),
    bookIds: new Set(open.map((r) => r.bookId ?? "")),
  };
}

/** Clubs (or reads) that people the person follows have a place in, the one with the most of them first. */
export async function withFriends(
  db: Db,
  userId: string,
  kind: FindKind,
  limit: number,
): Promise<{ row: Club; friendIds: string[] }[]> {
  const [held, seats] = await Promise.all([
    heldIds(db, userId),
    db
      .select({ clubId: clubMembers.clubId, userId: clubMembers.userId })
      .from(clubMembers)
      .where(
        and(
          inArray(clubMembers.status, SEATED),
          inArray(
            clubMembers.userId,
            db
              .select({ id: follows.followingId })
              .from(follows)
              .where(eq(follows.followerId, userId)),
          ),
          inArray(
            clubMembers.clubId,
            db
              .select({ id: clubs.id })
              .from(clubs)
              .where(and(listed, kinds[kind], isNull(clubs.finishedAt))),
          ),
        ),
      )
      .limit(500),
  ]);
  const friends = new Map<string, string[]>();
  for (const s of seats) {
    if (held.has(s.clubId)) continue;
    friends.set(s.clubId, [...(friends.get(s.clubId) ?? []), s.userId]);
  }
  const ids = [...friends.keys()].sort(
    (a, b) => (friends.get(b)?.length ?? 0) - (friends.get(a)?.length ?? 0),
  );
  const rows = await rowsById(db, ids.slice(0, limit), kind);
  return rows.map((row) => ({ row, friendIds: friends.get(row.id) ?? [] }));
}

/** How many other readers started this book in the last seven days. */
export async function startedThisWeek(
  db: Db,
  bookId: string,
  userId: string,
  now: Date,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${readThroughs.userId})` })
    .from(readThroughs)
    .where(
      and(
        eq(readThroughs.bookId, bookId),
        ne(readThroughs.userId, userId),
        gte(readThroughs.startedAt, new Date(now.getTime() - WEEK_MS)),
      ),
    );
  return row?.n ?? 0;
}

/**
 * This week's open reads of a book, newest first: free, at each reader's own pace, anyone may walk in. The caller takes the first
 * with a seat left.
 */
export function weekReads(db: Db, bookId: string, now: Date): Promise<Club[]> {
  return db
    .select()
    .from(clubs)
    .where(
      and(
        listed,
        kinds.read,
        eq(clubs.currentBookId, bookId),
        eq(clubs.selfPaced, true),
        eq(clubs.memberApproval, false),
        eq(clubs.adultsOnly, false),
        isNull(clubs.priceCents),
        isNull(clubs.finishedAt),
        gte(clubs.createdAt, new Date(now.getTime() - WEEK_MS)),
      ),
    )
    .orderBy(desc(clubs.createdAt))
    .limit(5);
}

/** The listed book clubs, for the sitemap. */
export function sitemapClubs(db: Db) {
  return db
    .select({ slug: clubs.slug, updatedAt: clubs.updatedAt })
    .from(clubs)
    .where(and(listed, kinds.club, isNotNull(clubs.slug)))
    .orderBy(desc(clubs.updatedAt))
    .limit(5000);
}
