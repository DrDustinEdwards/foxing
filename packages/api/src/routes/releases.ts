import {
  createReleaseInput,
  DOCX_MAX_BYTES,
  putReleaseChapterInput,
  putReleaseChapterQuery,
  type PutReleaseChapter,
  RELEASE_IMPORT_MAX_BYTES,
  releasePageInput,
  releasesDomain,
  updateReleaseInput,
  writersDomain,
} from "@foxing/core";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { Hono, type Context } from "hono";
import { errors } from "../error";
import { hasVersion, parseJson, readUpload, requireOpen, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import { readBilling } from "./reads";

// A writer's releases: the book, its stated rights and its chapters. Chapters come in typed (Markdown or HTML, as JSON) or as a Word
// file sent as the raw body; Carrel sends the same to its own route, and both end in core's putReleaseChapter.
export const releaseRoutes = new Hono<Env>();

/** A typed chapter with its pictures inside it: past the 1 MB of an ordinary JSON body. */
const CHAPTER_JSON_MAX_BYTES = 6 * 1024 * 1024;

function files(c: Context<Env>): R2Bucket {
  const bucket = c.env.MEDIA;
  if (!bucket) throw errors.serviceUnavailable("Releases are not set up.");
  return bucket;
}

/** A plain name for old browsers, and the book's own title for the rest. */
const download = (filename: string) =>
  `attachment; filename="book.${filename.split(".").at(-1)}"; filename*=UTF-8''${encodeURIComponent(filename)}`;

/** The chapter a request carries: JSON, or a Word file as the body with its fields in the query. Carrel's route reads it the same way. */
async function chapterInput(c: Context<Env>): Promise<PutReleaseChapter> {
  if (/^application\/json\b/i.test(c.req.header("content-type") ?? "")) {
    const { format, content, ...fields } = await parseJson(
      c,
      putReleaseChapterInput,
      CHAPTER_JSON_MAX_BYTES,
    );
    return { ...fields, source: { format, content } };
  }
  const fields = putReleaseChapterQuery.parse(c.req.query());
  return { ...fields, source: { format: "docx", bytes: await readUpload(c, DOCX_MAX_BYTES) } };
}

releaseRoutes.get("/releases", async (c) => {
  const session = requireSession(c);
  return c.json({ releases: await releasesDomain.listReleases(c.get("db"), session.id) });
});

releaseRoutes.post("/releases", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseJson(c, createReleaseInput);
  const release = await releasesDomain.createRelease(
    c.get("db"),
    { userId: session.id, displayName: c.get("profile")?.displayName },
    input,
  );
  return c.json({ release }, 201);
});

releaseRoutes.get("/releases/:id", async (c) => {
  const session = requireSession(c);
  const release = await releasesDomain.getRelease(c.get("db"), session.id, c.req.param("id"));
  return c.json({ release });
});

releaseRoutes.patch("/releases/:id", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseJson(c, updateReleaseInput);
  const release = await releasesDomain.updateRelease(
    c.get("db"),
    session.id,
    c.req.param("id"),
    input,
  );
  return c.json({ release });
});

releaseRoutes.delete("/releases/:id", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  return c.json(
    await releasesDomain.removeRelease(c.get("db"), files(c), session.id, c.req.param("id")),
  );
});

releaseRoutes.put("/releases/:id/page", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseJson(c, releasePageInput);
  const id = c.req.param("id");
  requireOpen(c, "writers");
  await writersDomain.setReleasePage(
    c.get("db"),
    session.id,
    id,
    input,
    readBilling(c).payoutsEnabled,
  );
  return c.json({ release: await releasesDomain.getRelease(c.get("db"), session.id, id) });
});

releaseRoutes.delete("/releases/:id/page", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const id = c.req.param("id");
  await writersDomain.takeOffPage(c.get("db"), session.id, id);
  return c.json({ release: await releasesDomain.getRelease(c.get("db"), session.id, id) });
});

releaseRoutes.post("/releases/:id/import", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const bucket = files(c);
  const bytes = await readUpload(c, RELEASE_IMPORT_MAX_BYTES);
  const { release, job } = await releasesDomain.startReleaseImport(
    c.get("db"),
    bucket,
    session.id,
    c.req.param("id"),
    bytes,
  );
  c.executionCtx.waitUntil(
    job().catch((error: unknown) =>
      logEvent("release_import_failed", { book_id: c.req.param("id"), error }, { level: "error" }),
    ),
  );
  return c.json({ release }, 202);
});

releaseRoutes.post("/releases/:id/chapters", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const chapter = await releasesDomain.putReleaseChapter(
    c.get("db"),
    files(c),
    session.id,
    c.req.param("id"),
    await chapterInput(c),
  );
  return c.json({ chapter });
});

releaseRoutes.get("/releases/:id/chapters/:chapterId", async (c) => {
  const session = requireSession(c);
  return c.json(
    await releasesDomain.releaseChapterText(
      c.get("db"),
      files(c),
      session.id,
      c.req.param("id"),
      c.req.param("chapterId"),
    ),
  );
});

releaseRoutes.get("/releases/:id/text", rateLimit("read"), async (c) => {
  const session = requireSession(c);
  const { body, filename } = await releasesDomain.releaseText(
    c.get("db"),
    files(c),
    session.id,
    c.req.param("id"),
  );
  return c.body(body, 200, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Disposition": download(filename),
  });
});

releaseRoutes.get("/releases/:id/epub", rateLimit("read"), async (c) => {
  const session = requireSession(c);
  const { body, version, filename } = await releasesDomain.releaseEpub(
    c.get("db"),
    files(c),
    session.id,
    c.req.param("id"),
  );
  const etag = `"${version}"`;
  const headers = { ETag: etag, "Cache-Control": "private, no-cache" };
  if (hasVersion(c, etag)) return c.body(null, 304, headers);
  return c.body(body(), 200, {
    "Content-Type": "application/epub+zip",
    "Content-Disposition": download(filename),
    ...headers,
  });
});
