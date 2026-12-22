// The two answers the companion needs from the gate: which chapters' text this viewer may open, and the leader's guidance they may see.
// The rules are the gate table's "text" and "intro and leader notes" columns; the companion asks nothing else.
import { and, eq, isNotNull, lte } from "drizzle-orm";
import { bookKind } from "../domain/chapters";
import { canModerate, isActiveMember } from "../domain/membership";
import { type Db, inList } from "../db";
import type { ClubMemberRole } from "../enums";
import type { Book } from "../repositories/catalog/books";
import * as clubsRepo from "../repositories/clubs";
import { readChapters } from "../schema";

async function seat(db: Db, viewerId: string, readId: string | undefined) {
  const row = readId ? await clubsRepo.getMembership(db, readId, viewerId) : null;
  return row && isActiveMember(row.status) ? row : null;
}

const opened = (db: Db, readId: string, now: Date) =>
  db
    .select({ chapterId: readChapters.chapterId, intro: readChapters.intro })
    .from(readChapters)
    .where(
      and(
        eq(readChapters.clubId, readId),
        isNotNull(readChapters.opensAt),
        lte(readChapters.opensAt, now),
      ),
    );

/**
 * The chapters whose text this viewer may open: "all" for a classic, the viewer's own upload or book, and the people leading the read;
 * the opened chapters for a seat in a read of a release; null when the viewer may not open the book at all.
 */
export async function openChapterIds(
  db: Db,
  viewerId: string,
  book: Pick<Book, "id" | "sourceType" | "addedBy" | "withdrawnBy">,
  readId?: string,
  now: Date = new Date(),
): Promise<Set<string> | "all" | null> {
  if (book.withdrawnBy === "admin") return null;
  const kind = bookKind(book);
  if (kind === "classic" || book.addedBy === viewerId) return "all";
  if (kind !== "release") return null;
  const mine = await seat(db, viewerId, readId);
  const read = mine && readId ? await clubsRepo.getClubById(db, readId) : null;
  if (!mine || read?.currentBookId !== book.id) return null;
  if (canModerate(mine.role as ClubMemberRole)) return "all";
  return new Set((await opened(db, read.id, now)).map((r) => r.chapterId));
}

/** The leader's intro for each of these chapters that has opened, for a viewer with a seat in the read (leaders see every one). */
export async function leaderGuidance(
  db: Db,
  viewerId: string,
  readId: string,
  chapterIds: string[],
  now: Date = new Date(),
): Promise<{ chapterId: string; text: string }[]> {
  const mine = await seat(db, viewerId, readId);
  if (!mine || chapterIds.length === 0) return [];
  const rows = canModerate(mine.role as ClubMemberRole)
    ? await db
        .select({ chapterId: readChapters.chapterId, intro: readChapters.intro })
        .from(readChapters)
        .where(and(eq(readChapters.clubId, readId), inList(readChapters.chapterId, chapterIds)))
    : (await opened(db, readId, now)).filter((r) => chapterIds.includes(r.chapterId));
  return rows.flatMap((r) => (r.intro?.trim() ? [{ chapterId: r.chapterId, text: r.intro }] : []));
}
