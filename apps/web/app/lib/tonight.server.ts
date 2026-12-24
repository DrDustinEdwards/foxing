import { bookChapterList, type Db } from "@foxing/core";
import type { Bar } from "~/lib/tonight";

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
