import { Hono } from "hono";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { addUpload, removeUpload, unpackUpload } from "@foxing/core";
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
  const db = c.get("db");
  const book = await addUpload(db, bucket, session.id, { size, body: c.req.raw.body });
  // Started here so most books are ready in seconds; the upload sweep finishes any this run does not (core sweepUploads).
  c.executionCtx.waitUntil(
    unpackUpload(db, bucket, book.bookId).catch((error: unknown) =>
      logEvent("upload_unpack_failed", { book_id: book.bookId, error }, { level: "error" }),
    ),
  );
  return c.json(book, 202);
});

uploadRoutes.delete("/uploads/:bookId", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const bucket = c.env.MEDIA;
  if (!bucket) throw errors.serviceUnavailable("Uploads are not set up.");
  await removeUpload(c.get("db"), bucket, session.id, c.req.param("bookId"));
  return c.json({ ok: true });
});
