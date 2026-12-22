// The one picture a post in a club or a read may carry. It is sent first as raw bytes and kept in MEDIA under its sender's id; the
// post then names it. It is served only through the gate, to whoever may read the post. A book's forum takes no pictures: anyone
// signed in writes there, and nothing looks at a picture before it shows.
import { nanoid } from "nanoid";
import { and, eq, ne, sql } from "drizzle-orm";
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
  if (starts(b, 0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (starts(b, 0, 0x52, 0x49, 0x46, 0x46) && starts(b, 8, 0x57, 0x45, 0x42, 0x50))
    return "image/webp";
  return null;
}

/**
 * A JPEG without the parts a camera adds about where and with what it was taken (APP1 Exif and XMP, APP13). The apps redraw a
 * picture before sending it, which drops them already; this is for a client that did not.
 */
export function withoutCameraData(b: Uint8Array): Uint8Array {
  if (photoKind(b) !== "image/jpeg") return b;
  const keep: Uint8Array[] = [b.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= b.length && b[at] === 0xff) {
    const marker = b[at + 1];
    // Start of scan: the picture itself, to the end.
    if (marker === 0xda) break;
    const size = 2 + ((b[at + 2] << 8) | b[at + 3]);
    if (marker !== 0xe1 && marker !== 0xed) keep.push(b.subarray(at, at + size));
    at += size;
  }
  keep.push(b.subarray(at));
  const out = new Uint8Array(keep.reduce((n, part) => n + part.length, 0));
  let to = 0;
  for (const part of keep) {
    out.set(part, to);
    to += part.length;
  }
  return out;
}

export async function addPostPhoto(
  bucket: R2Bucket,
  userId: string,
  body: ArrayBuffer,
): Promise<{ imageKey: string }> {
  if (body.byteLength > PHOTO_MAX_BYTES)
    throw domainErrors.validation("That picture is over 5 MB.");
  const bytes = withoutCameraData(new Uint8Array(body));
  const contentType = photoKind(bytes);
  if (!contentType) throw domainErrors.validation("Send a JPEG, PNG, WebP or GIF picture.");
  const imageKey = `${PREFIX}${userId}/${nanoid()}`;
  await bucket.put(imageKey, bytes, { httpMetadata: { contentType } });
  return { imageKey };
}

/** A post may name only a picture its own writer sent, that no other post carries. */
export async function assertOwnPhoto(db: Db, userId: string, imageKey: string, postId = "") {
  const [used] = imageKey.startsWith(`${PREFIX}${userId}/`)
    ? await db
        .select({ id: clubPosts.id })
        .from(clubPosts)
        .where(and(eq(clubPosts.imageKey, imageKey), ne(clubPosts.id, postId)))
        .limit(1)
    : [{ id: "" }];
  if (used) throw domainErrors.validation("That picture cannot be used here.");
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

/** Removes pictures no post names: sent and never posted, or left behind when their post's row went with its account. */
export async function sweepPostPhotos(db: Db, bucket: R2Bucket, now = Date.now()): Promise<number> {
  let removed = 0;
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const listed = await bucket.list({ prefix: PREFIX, cursor });
    const old = listed.objects
      .filter((o) => o.uploaded.getTime() < now - KEEP_UNUSED_MS)
      .map((o) => o.key);
    if (old.length > 0) {
      const named = await db
        .select({ key: clubPosts.imageKey })
        .from(clubPosts)
        .where(sql`${clubPosts.imageKey} IN (SELECT value FROM json_each(${JSON.stringify(old)}))`);
      const kept = new Set(named.map((n) => n.key));
      const gone = old.filter((key) => !kept.has(key));
      if (gone.length > 0) await bucket.delete(gone);
      removed += gone.length;
    }
    if (!listed.truncated) break;
    cursor = listed.cursor;
  }
  return removed;
}
