// Foxing's own monthly pick; the picks of celebrity and store clubs are in picks.ts.
import type { BotmEntry, DiscoverPage } from "@foxing/types";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../../db";
import { bookOfTheMonth, books } from "../../schema";

const book = {
  slug: books.slug,
  title: books.title,
  author: books.author,
  coverUrl: books.coverUrl,
  description: books.description,
  publicationYear: books.publicationYear,
  yearLabel: books.yearLabel,
};

/** The published picks, newest first. One published ahead of its month waits for it. */
export function listBotm(db: Db, now = new Date()): Promise<BotmEntry[]> {
  const month = now.getUTCFullYear() * 12 + now.getUTCMonth() + 1;
  return db
    .select({
      id: bookOfTheMonth.id,
      year: bookOfTheMonth.year,
      month: bookOfTheMonth.month,
      category: bookOfTheMonth.category,
      curatorNote: bookOfTheMonth.curatorNote,
      book,
    })
    .from(bookOfTheMonth)
    .leftJoin(books, eq(books.id, bookOfTheMonth.bookId))
    .where(
      and(
        eq(bookOfTheMonth.isPublished, true),
        sql`${bookOfTheMonth.year} * 12 + ${bookOfTheMonth.month} <= ${month}`,
      ),
    )
    .orderBy(desc(bookOfTheMonth.year), desc(bookOfTheMonth.month), desc(bookOfTheMonth.createdAt));
}

/** The homepage's featured-book slot: the published Book of the Month, else a staff pick; null when neither exists, so the section self-omits. */
export async function getTodaysPick(db: Db): Promise<DiscoverPage["todaysPick"]> {
  const [botm] = await listBotm(db);
  if (botm?.book) return { source: "botm", book: botm.book, note: botm.curatorNote };
  const [pick] = await db
    .select({ book, note: books.staffPickNote })
    .from(books)
    .where(and(eq(books.sourceType, "catalog"), eq(books.isStaffPick, true)))
    .orderBy(desc(books.updatedAt))
    .limit(1);
  return pick ? { source: "staff", ...pick } : null;
}
