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
  const declared = Number(c.req.header("content-length") ?? 0);
  if (declared > UPLOAD_MAX_BYTES) throw errors.tooLarge();
  const bytes = await c.req.arrayBuffer();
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
