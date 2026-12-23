// Wire helpers: Dates leave core as epoch milliseconds, so loader data and JSON agree.
import type * as W from "@foxing/types";
import { inList, type Db } from "../db";
import { books } from "../schema";

export { toMs as ms } from "@dustinedwards/site-runtime/time";

export async function bookRefs(db: Db, ids: (string | null)[]): Promise<Map<string, W.BookRef>> {
  const wanted = ids.filter((id) => id !== null);
  if (wanted.length === 0) return new Map();
  const rows = await db
    .select({
      id: books.id,
      slug: books.slug,
      title: books.title,
      author: books.author,
      coverUrl: books.coverUrl,
    })
    .from(books)
    .where(inList(books.id, wanted));
  return new Map(rows.map((r) => [r.id, r]));
}
