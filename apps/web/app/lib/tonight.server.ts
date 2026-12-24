import { logEvent } from "@dustinedwards/site-runtime/log";
import { bookChapterList, catalogRepo, type Db, finishedChapterIds } from "@foxing/core";
import type { ProfileBook, TodayRead } from "@foxing/types";
import { type Bar, seatPlace } from "~/lib/tonight";

type ChapterArgs = [
  db: Db,
  bucket: R2Bucket | undefined,
  viewerId: string | null,
  book: Parameters<typeof bookChapterList>[3],
];

/** A book's body chapters: front and back matter are not chapters to a reader. */
export const bodyChapters = async (...book: ChapterArgs) =>
  (await bookChapterList(...book)).chapters.filter((c) => c.isBody);

/** The same chapters as the bars need them. */
export const bodyBars = async (...book: ChapterArgs): Promise<Bar[]> =>
  (await bodyChapters(...book)).map((c) => ({ id: c.id, minutes: c.minutes }));

/**
 * The book Today opens on: the one read alone, else the first read's. Its chapters give the bars and the minutes;
 * a book with no text to count shows its share read instead.
 */
export async function tonightFor(
  db: Db,
  bucket: R2Bucket | undefined,
  userId: string,
  reading: (ProfileBook & { progressPct: number }) | null,
  seat: TodayRead | null,
) {
  const inRead = reading ? null : seat;
  const id = reading?.bookId ?? inRead?.read.book.id;
  if (!id) return null;
  try {
    const book = await catalogRepo.getBookById(db, id, userId);
    if (!book) return null;
    const [chapters, finished] = await Promise.all([
      bodyBars(db, bucket, userId, book),
      finishedChapterIds(db, userId, id),
    ]);
    const read = new Set(finished);
    return {
      book: {
        slug: book.slug,
        title: book.title,
        author: book.author,
        coverUrl: book.coverUrl,
      },
      progressPct: reading?.progressPct ?? 0,
      chapters,
      finished: chapters.filter((c) => read.has(c.id)).map((c) => c.id),
      // In a read, the chapter is the read's own and opens on its page; alone, the reader opens where they were.
      ...(inRead ? seatPlace(inRead) : { nextId: null, caughtUp: false, lastOpenId: null }),
      seat: inRead,
    };
  } catch (error) {
    logEvent("today_row_failed", { row: "tonight", error }, { level: "error" });
    return null;
  }
}

export type TonightData = NonNullable<Awaited<ReturnType<typeof tonightFor>>>;
