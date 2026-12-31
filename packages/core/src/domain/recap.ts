// Year in Reading recap payload; the public variant is visibility-gated at the route and the OG image renders from the same payload.
import type { Db } from "../db";
import * as diaryRepo from "../repositories/diary";
import * as recapRepo from "../repositories/recap";
import { visibleVisibilitiesFor } from "./social";

type RecapBook = {
  bookId: string;
  title: string;
  author: string;
  slug: string;
  coverUrl: string | null;
  ratingHalf: number | null;
};

export type Recap = {
  year: number;
  booksFinished: number;
  totalWords: number;
  distinctAuthors: number;
  averageRating: number | null; // in stars (0-5), over rated finishes
  topBooks: RecapBook[]; // highest-rated finishes, up to 5
  finished: RecapBook[]; // all finishes, oldest first
};

export async function getRecap(
  db: Db,
  userId: string,
  viewerId: string | null,
  year: number,
  timezone: string | null = null,
): Promise<Recap> {
  const finishedRows = await recapRepo.listFinishedInYear(db, userId, viewerId, year, timezone);

  // Overlay each finish with the latest rating for that book this viewer may see, all in one query.
  const ratings = await diaryRepo.latestRatingsForBooks(
    db,
    userId,
    viewerId,
    await visibleVisibilitiesFor(db, userId, viewerId),
    finishedRows.map((b) => b.bookId),
  );
  const withRatings: RecapBook[] = finishedRows.map((b) => ({
    bookId: b.bookId,
    title: b.title,
    author: b.author,
    slug: b.slug,
    coverUrl: b.coverUrl,
    ratingHalf: ratings.get(b.bookId) ?? null,
  }));

  const rated = withRatings.filter((b) => b.ratingHalf != null);
  const averageRating =
    rated.length === 0
      ? null
      : rated.reduce((s, b) => s + (b.ratingHalf as number), 0) / rated.length / 2;

  const topBooks = [...rated]
    .sort((a, b) => (b.ratingHalf as number) - (a.ratingHalf as number))
    .slice(0, 5);

  return {
    year,
    booksFinished: finishedRows.length,
    totalWords: finishedRows.reduce((s, b) => s + (b.wordCount ?? 0), 0),
    distinctAuthors: new Set(finishedRows.map((b) => b.author)).size,
    averageRating,
    topBooks,
    finished: withRatings,
  };
}
