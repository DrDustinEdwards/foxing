import { bookChapterList, type Db } from "@foxing/core";
import type { Bar } from "~/lib/tonight";

/** A book's body chapters as the bars need them: front and back matter are not chapters to a reader. */
export async function bodyBars(
  db: Db,
  bucket: R2Bucket | undefined,
  viewerId: string | null,
  book: Parameters<typeof bookChapterList>[3],
): Promise<Bar[]> {
  const list = await bookChapterList(db, bucket, viewerId, book);
  return list.chapters
    .filter((c) => c.isBody)
    .map((c) => ({ id: c.id, minutes: c.minutes }));
}
