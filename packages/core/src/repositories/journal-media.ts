// The Journal's reads of the media library (schema/media.ts, written only by site-api's d1MediaStore). A post uses a file when its
// cover, share image or markdown names the file's address (/media/<key>).
import { asc, eq, sql } from "drizzle-orm";
import { type Db, inList } from "../db";
import { journalPosts, media } from "../schema";

export type JournalMediaRow = typeof media.$inferSelect;

export const JOURNAL_MEDIA_PATH = "/media/";

/** The places a post can name a file. */
const PLACES = { inCover: "cover_image_url", inShare: "og_image_url", inBody: "content" };
const names = (column: string, key: string) =>
  `instr(coalesce(journal_posts.${column}, ''), '${JOURNAL_MEDIA_PATH}' || ${key}) > 0`;
const namedBy = (key: string) =>
  Object.values(PLACES)
    .map((column) => names(column, key))
    .join(" OR ");

/** d1MediaStore's `inUse`: a post names the file (every `?` is its key), so a delete never removes a file a post saved during it uses. */
export const JOURNAL_MEDIA_IN_USE = `EXISTS (SELECT 1 FROM journal_posts WHERE ${namedBy("?")})`;

const inPlace = (place: keyof typeof PLACES) =>
  sql.raw(names(PLACES[place], "media.key")).mapWith(Boolean);

export async function getJournalMedia(db: Db, key: string): Promise<JournalMediaRow | null> {
  const [row] = await db.select().from(media).where(eq(media.key, key)).limit(1);
  return row ?? null;
}

export async function getJournalMediaMany(db: Db, keys: string[]): Promise<JournalMediaRow[]> {
  if (keys.length === 0) return [];
  return db.select().from(media).where(inList(media.key, keys));
}

/** The posts using each file, and where; only the given keys when present; a file no post uses has no row. */
export async function journalMediaUses(db: Db, keys?: string[]) {
  return db
    .select({
      key: media.key,
      slug: journalPosts.slug,
      title: journalPosts.title,
      inCover: inPlace("inCover"),
      inShare: inPlace("inShare"),
      inBody: inPlace("inBody"),
    })
    .from(media)
    .innerJoin(journalPosts, sql.raw(`(${namedBy("media.key")})`))
    .where(keys && inList(media.key, keys))
    .orderBy(asc(media.key), asc(journalPosts.slug));
}
