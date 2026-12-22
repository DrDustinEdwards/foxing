import { Hono } from "hono";
import { addUpload, removeUpload, UPLOAD_MAX_BYTES } from "@foxing/core";
import { errors } from "../error";
import { requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

// A reader's own DRM-free EPUB, sent as the raw request body: the file becomes a private book in their library.
export const uploadRoutes = new Hono<Env>();

uploadRoutes.post("/uploads", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const bucket = c.env.MEDIA;
  if (!bucket) throw errors.serviceUnavailable("Uploads are not set up.");
  // Read to the cap as it arrives: a missing or false Content-Length cannot get past it.
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for await (const chunk of c.req.raw.body ?? []) {
    size += chunk.byteLength;
    if (size > UPLOAD_MAX_BYTES) throw errors.tooLarge();
    chunks.push(chunk);
  }
  const bytes = await new Blob(chunks).arrayBuffer();
  const book = await addUpload(
    c.get("db"),
    bucket,
    { userId: session.id, timezone: c.get("profile")?.timezone },
    bytes,
  );
  return c.json(book, 201);
});

uploadRoutes.delete("/uploads/:bookId", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const bucket = c.env.MEDIA;
  if (!bucket) throw errors.serviceUnavailable("Uploads are not set up.");
  await removeUpload(c.get("db"), bucket, session.id, c.req.param("bookId"));
  return c.json({ ok: true });
});
