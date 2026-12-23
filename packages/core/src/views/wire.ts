// Wire helpers: Dates leave core as epoch milliseconds, so loader data and JSON agree.
import type * as W from "@foxing/types";
import { inList, type Db } from "../db";
import { books } from "../schema";

export { toMs as ms } from "@dustinedwards/site-runtime/time";

/** A list read by its place: the cursor is how many rows came before, for one whose order has no single column to go on from. */
export async function pageFrom<Row>(
  cursor: string | null | undefined,
  size: number,
  read: (limit: number, offset: number) => Promise<Row[]>,
): Promise<{ rows: Row[]; nextCursor: W.NextCursor }> {
  const offset = /^\d{1,7}$/.test(cursor ?? "") ? Number(cursor) : 0;
  const rows = await read(size + 1, offset);
  return {
    rows: rows.slice(0, size),
    nextCursor: rows.length > size ? String(offset + size) : null,
  };
}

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
