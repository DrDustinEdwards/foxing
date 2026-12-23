// Who a reader shares reading with, and the passages many readers marked on a classic. Notes shared with a read are read by the
// gate (domain/note-lists.ts).
import { and, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { chunked, type Db } from "../db";
import { annotations, clubMembers, clubs, closeFriends } from "../schema";
import { notBlocked } from "./safety";

/** V with names, for the reader's "Share to club" toggle. */
export async function shareableClubsForBook(
  db: Db,
  viewerId: string,
  bookId: string,
): Promise<{ id: string; name: string }[]> {
  const rows = await db
    .select({ id: clubs.id, name: clubs.name })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(
      and(
        eq(clubMembers.userId, viewerId),
        eq(clubMembers.status, "active"),
        eq(clubs.currentBookId, bookId),
        // A draft or a called-off read takes no shared notes. One still running comes before a finished one, newest seat first.
        isNotNull(clubs.publishedAt),
        isNull(clubs.cancelledAt),
      ),
    )
    .orderBy(sql`${clubs.finishedAt} is not null`, desc(clubMembers.joinedAt));
  const seen = new Map<string, string>();
  for (const r of rows) if (!seen.has(r.id)) seen.set(r.id, r.name);
  return [...seen.entries()].map(([id, name]) => ({ id, name }));
}

/** A: other users the viewer has not blocked who are active members of any club in V; their visibility='club' annotations are entitled. */
export async function coReadingAuthorIds(
  db: Db,
  clubIds: string[],
  viewerId: string,
): Promise<string[]> {
  if (clubIds.length === 0) return [];
  const out = new Set<string>();
  for (const chunk of chunked(clubIds)) {
    const rows = await db
      .select({ userId: clubMembers.userId })
      .from(clubMembers)
      .where(
        and(
          inArray(clubMembers.clubId, chunk),
          eq(clubMembers.status, "active"),
          notBlocked(db, viewerId, clubMembers.userId),
        ),
      );
    for (const r of rows) if (r.userId !== viewerId) out.add(r.userId);
  }
  return [...out];
}

/** F: authors who added the viewer to their close friends (a block ends that, repositories/safety.ts); their visibility='friends' annotations are entitled. */
export async function closeFriendAuthorIds(db: Db, viewerId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: closeFriends.userId })
    .from(closeFriends)
    .where(eq(closeFriends.friendId, viewerId));
  return [...new Set(rows.map((r) => r.userId))];
}

export type PopularRow = {
  normalizedText: string;
  count: number;
  locator: Record<string, unknown> | null;
};

/** Passages >= 3 DISTINCT users highlighted publicly (never a private or club one), anchored on the earliest locator. */
export async function popularHighlights(db: Db, bookId: string): Promise<PopularRow[]> {
  // Grouped in SQL, so a book with many public highlights sends back one row per popular passage, not every row.
  // SQLite takes a bare column (locator) from the row that min() picked, which is the earliest highlight.
  const readers = sql<number>`count(distinct ${annotations.userId})`;
  const rows = await db
    .select({
      normalizedText: annotations.normalizedText,
      count: readers,
      locator: annotations.locator,
      earliest: sql<number>`min(${annotations.createdAt})`,
    })
    .from(annotations)
    .where(
      and(
        eq(annotations.bookId, bookId),
        eq(annotations.type, "highlight"),
        eq(annotations.visibility, "public"),
        isNull(annotations.heldAt),
        isNotNull(annotations.normalizedText),
      ),
    )
    .groupBy(annotations.normalizedText)
    .having(gte(readers, popularThreshold()));
  return rows.map((r) => ({
    normalizedText: r.normalizedText as string,
    count: Number(r.count),
    locator: r.locator ?? null,
  }));
}

function popularThreshold(): number {
  return 3;
}
