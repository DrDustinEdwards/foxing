import { Hono } from "hono";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { addClassic, addUpload, removeUpload, unpackUpload } from "@foxing/core";
import type { UploadItem } from "@foxing/types";
import type { Context } from "hono";
import { UPLOAD_MAX_BYTES, UPLOAD_TOO_BIG } from "@foxing/types";
import { AppError, errors } from "../error";
import { requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

// A reader's own DRM-free EPUB or Kindle file, sent as the raw request body: the file becomes a private book in their library.
export const uploadRoutes = new Hono<Env>();

uploadRoutes.post("/uploads", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const bucket = c.env.MEDIA;
  if (!bucket) throw errors.serviceUnavailable("Uploads are not set up.");
  const size = Number(c.req.header("Content-Length"));
  if (!c.req.raw.body || !size)
    throw new AppError(411, "length_required", "Send the file with its Content-Length.");
  if (size > UPLOAD_MAX_BYTES) throw errors.tooLarge(UPLOAD_TOO_BIG);
  return accepted(
    c,
    bucket,
    await addUpload(c.get("db"), bucket, session.id, { size, body: c.req.raw.body }),
  );
});

// A classic from Project Gutenberg, by its number there: Foxing fetches the file itself, so no address comes from the reader.
uploadRoutes.post("/uploads/classic/:id", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const bucket = c.env.MEDIA;
  if (!bucket) throw errors.serviceUnavailable("Uploads are not set up.");
  const id = Number(c.req.param("id"));
  return accepted(c, bucket, await addClassic(c.get("db"), bucket, session.id, id, fetch));
});

/** Unpacking starts here so most books are ready in seconds; the upload sweep finishes any this run does not (core sweepUploads). */
function accepted(c: Context<Env>, bucket: R2Bucket, book: UploadItem) {
  c.executionCtx.waitUntil(
    unpackUpload(c.get("db"), bucket, book.bookId).catch((error: unknown) =>
      logEvent("upload_unpack_failed", { book_id: book.bookId, error }, { level: "error" }),
    ),
  );
  return c.json(book, 202);
}

uploadRoutes.delete("/uploads/:bookId", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const bucket = c.env.MEDIA;
  if (!bucket) throw errors.serviceUnavailable("Uploads are not set up.");
  await removeUpload(c.get("db"), bucket, session.id, c.req.param("bookId"));
  return c.json({ ok: true });
});
