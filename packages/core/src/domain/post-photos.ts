// The one picture a post in a club or a read may carry. It is sent first as raw bytes and kept in MEDIA under its sender's id; the
// post then names it. It is served only through the gate, to whoever may read the post. A book's forum takes no pictures: anyone
// signed in writes there, and nothing looks at a picture before it shows.
import { nanoid } from "nanoid";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../db";
import { clubPosts } from "../schema";
import { domainErrors } from "./errors";

export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const PREFIX = "post-photos/";
/** A picture sent and never posted is kept this long. */
const KEEP_UNUSED_MS = 24 * 3_600_000;

const starts = (b: Uint8Array, at: number, ...bytes: number[]) =>
  bytes.every((v, i) => b[at + i] === v);

/** The picture's kind by its first bytes, never by what the sender called it. Null for anything else. */
export function photoKind(b: Uint8Array): string | null {
  if (starts(b, 0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(b, 0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(b, 0, 0x52, 0x49, 0x46, 0x46) && starts(b, 8, 0x57, 0x45, 0x42, 0x50))
    return "image/webp";
  return null;
}

const joined = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let to = 0;
  for (const part of parts) {
    out.set(part, to);
    to += part.length;
  }
  return out;
};
const word = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

/** APP1 (Exif, XMP), APP13 and comments. */
const JPEG_DROPPED = new Set([0xe1, 0xed, 0xfe]);
/** JPEG: up to its end marker, since a phone's motion photo carries a film with its own data after it. */
function jpegWithout(b: Uint8Array) {
  const keep = [b.subarray(0, 2)];
  // Within a scan, 0xff is followed by a zero or a restart marker; anything else ends it.
  const inScan = (at: number) =>
    at < b.length &&
    (b[at] !== 0xff || b[at + 1] === 0 || (b[at + 1] >= 0xd0 && b[at + 1] <= 0xd7));
  let at = 2;
  while (at + 4 <= b.length && b[at] === 0xff && b[at + 1] !== 0xd9) {
    const marker = b[at + 1];
    let end = marker === 0xff ? at + 1 : at + 2 + ((b[at + 2] << 8) | b[at + 3]);
    if (marker === 0xda) while (inScan(end)) end++;
    if (!JPEG_DROPPED.has(marker)) keep.push(b.subarray(at, end));
    at = end;
  }
  return joined([...keep, Uint8Array.of(0xff, 0xd9)]);
}

const PNG_DROPPED = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);
/** PNG: drop the Exif, text and time chunks, and anything after the end. Each chunk is length, name, data, check. */
function pngWithout(b: Uint8Array) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const keep = [b.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= b.length && word(b, at - 8) !== "IEND") {
    const size = 12 + view.getUint32(at);
    if (!PNG_DROPPED.has(word(b, at + 4))) keep.push(b.subarray(at, at + size));
    at += size;
  }
  return joined(keep);
}

/** WebP: drop the EXIF and XMP chunks, clear their two flags in the header chunk, and write the new length. */
function webpWithout(b: Uint8Array) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const keep = [b.subarray(0, 12)];
  let at = 12;
  while (at + 8 <= b.length) {
    const size = 8 + view.getUint32(at + 4, true);
    const name = word(b, at);
    if (name !== "EXIF" && name !== "XMP ") keep.push(b.subarray(at, at + size + (size & 1)));
    at += size + (size & 1);
  }
  const out = joined(keep);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  if (word(out, 12) === "VP8X") out[20] &= ~0x0c;
  return out;
}

/**
 * A picture without what a camera or an editor adds about where, when and with what it was taken. The apps redraw a picture before
 * sending it, which drops all of it already; this is for a client that did not.
 */
export function withoutCameraData(b: Uint8Array): Uint8Array {
  const kind = photoKind(b);
  if (kind === "image/jpeg") return jpegWithout(b);
  if (kind === "image/png") return pngWithout(b);
  if (kind === "image/webp") return webpWithout(b);
  return b;
}

export async function addPostPhoto(
  bucket: R2Bucket,
  userId: string,
  sent: Uint8Array,
): Promise<{ imageKey: string }> {
  const bytes = withoutCameraData(sent);
  const contentType = photoKind(bytes);
  if (!contentType) throw domainErrors.validation("Send a JPEG, PNG, or WebP picture.");
  const imageKey = `${PREFIX}${userId}/${nanoid()}`;
  await bucket.put(imageKey, bytes, { httpMetadata: { contentType } });
  return { imageKey };
}

export const photoRefused = () => domainErrors.validation("That picture cannot be used here.");

/** A post may name only a picture its own writer sent, that is still kept and that no other post carries. */
export async function assertOwnPhoto(
  db: Db,
  bucket: R2Bucket | undefined,
  userId: string,
  imageKey: string,
) {
  const own = imageKey.startsWith(`${PREFIX}${userId}/`) && (await bucket?.head(imageKey));
  const [used] = own
    ? await db
        .select({ id: clubPosts.id })
        .from(clubPosts)
        .where(eq(clubPosts.imageKey, imageKey))
        .limit(1)
    : [];
  if (!own || used) throw photoRefused();
}

/** A post's picture, for a viewer the gate has already shown the post to (read-talk.ts postViewer). Null when it has none. */
export async function postPhoto(
  db: Db,
  bucket: R2Bucket,
  postId: string,
): Promise<R2ObjectBody | null> {
  const [post] = await db
    .select({ imageKey: clubPosts.imageKey })
    .from(clubPosts)
    .where(eq(clubPosts.id, postId));
  return post?.imageKey ? bucket.get(post.imageKey) : null;
}

/** Removes pictures no post, open report or kept report names: sent and never posted, or left behind when their post's row went with its account. */
export async function sweepPostPhotos(db: Db, bucket: R2Bucket, now = Date.now()): Promise<number> {
  let removed = 0;
  let cursor: string | undefined;
  do {
    const listed = await bucket.list({ prefix: PREFIX, cursor });
    const old = listed.objects
      .filter((o) => o.uploaded.getTime() < now - KEEP_UNUSED_MS)
      .map((o) => o.key);
    if (old.length > 0) {
      const named = await db.all<{
        key: string;
      }>(sql`SELECT value AS key FROM json_each(${JSON.stringify(old)})
        WHERE value IN (SELECT image_key FROM club_posts WHERE image_key IS NOT NULL
          UNION ALL SELECT reported_image FROM reports WHERE status = 'open' AND reported_image IS NOT NULL
          UNION ALL SELECT record ->> 'image' FROM report_copies WHERE record ->> 'image' IS NOT NULL)`);
      const kept = new Set(named.map((n) => n.key));
      const gone = old.filter((key) => !kept.has(key));
      if (gone.length > 0) await bucket.delete(gone);
      removed += gone.length;
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
  return removed;
}
