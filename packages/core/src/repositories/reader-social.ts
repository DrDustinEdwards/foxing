// Who a reader shares reading with, and the passages many readers marked on a classic. Notes shared with a read are read by the
// gate (domain/note-lists.ts).
import type { Locator } from "@foxing/types";
import { and, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../db";
import { SEATED } from "../domain/membership";
import { annotations, clubMembers, clubs } from "../schema";
import { notBlocked } from "./safety";

/** The reads of this book a reader has a seat in, for the reader's "Share to club" toggle. */
export async function shareableClubsForBook(
  db: Db,
  viewerId: string,
  bookId: string,
): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: clubs.id, name: clubs.name })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(
      and(
        eq(clubMembers.userId, viewerId),
        inArray(clubMembers.status, SEATED),
        eq(clubs.currentBookId, bookId),
        // A draft or a called-off read takes no shared notes. One still running comes before a finished one, newest seat first.
        isNotNull(clubs.publishedAt),
        isNull(clubs.cancelledAt),
      ),
    )
    .orderBy(sql`${clubs.finishedAt} is not null`, desc(clubMembers.joinedAt));
}

/** Whether two people hold a seat in one club or read, and neither blocks the other: what a note shared with "clubs" is open to. */
export async function shareAClub(db: Db, viewerId: string, authorId: string): Promise<boolean> {
  const mine = db
    .select({ id: clubMembers.clubId })
    .from(clubMembers)
    .innerJoin(clubs, and(eq(clubs.id, clubMembers.clubId), isNull(clubs.deletedAt)))
    .where(and(eq(clubMembers.userId, viewerId), inArray(clubMembers.status, SEATED)));
  const [row] = await db
    .select({ id: clubMembers.clubId })
    .from(clubMembers)
    .where(
      and(
        eq(clubMembers.userId, authorId),
        inArray(clubMembers.status, SEATED),
        inArray(clubMembers.clubId, mine),
        notBlocked(db, viewerId, clubMembers.userId),
      ),
    )
    .limit(1);
  return !!row;
}

export type PopularRow = {
  normalizedText: string;
  quote: string;
  count: number;
  locator: Locator | null;
};

/** How many readers must have marked a passage before it is shown as popular. */
const POPULAR_FROM = 3;

/** Passages that many different users highlighted publicly (never a private or club one), anchored on the earliest locator. */
export async function popularHighlights(db: Db, bookId: string): Promise<PopularRow[]> {
  // Grouped in SQL, so a book with many public highlights sends back one row per popular passage, not every row.
  // SQLite takes the bare columns (quote, locator) from the row that min() picked, which is the earliest highlight.
  const readers = sql<number>`count(distinct ${annotations.userId})`;
  const rows = await db
    .select({
      normalizedText: annotations.normalizedText,
      quote: annotations.selectedText,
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
        isNull(annotations.removedAt),
        isNotNull(annotations.normalizedText),
      ),
    )
    .groupBy(annotations.normalizedText)
    .having(gte(readers, POPULAR_FROM));
  return rows.map((r) => ({
    normalizedText: r.normalizedText as string,
    quote: r.quote ?? (r.normalizedText as string),
    count: Number(r.count),
    locator: r.locator ?? null,
  }));
}
