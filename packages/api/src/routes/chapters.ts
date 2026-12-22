// A book's chapters: the list, the edits its owner makes, the reader's own record of each chapter, listings (a chapter list for a
// book Foxing holds no text for), and the book as one EPUB packed from the files the website reads.
import {
  bookChapterList,
  bookFile,
  bookKind,
  catalogRepo,
  copyListing,
  createListing,
  createListingInput,
  fillCatalogChapters,
  refreshCatalogContents,
  finishChapter,
  finishChapterInput,
  mergeChapter,
  mergeChapterInput,
  searchListings,
  setBookChaptersInput,
  setChapters,
} from "@foxing/core";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import { errors } from "../error";
import { parseJson, parseOptionalJson, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import { audit, requireAdmin } from "./admin-shared";

export const chapterRoutes = new Hono<Env>();

async function bookOf(c: Context<Env>) {
  const book = await catalogRepo.getBookByIdOrSlug(c.get("db"), c.req.param("id") ?? "");
  if (!book) throw errors.notFound("Book not found.");
  return book;
}

/** Whether this viewer may open the book's text: a classic is anyone's, an upload or a release its owner's. */
function mayOpen(book: Awaited<ReturnType<typeof bookOf>>, viewerId: string | null): boolean {
  const kind = bookKind(book);
  if (kind === "classic") return catalogRepo.isReadable(book);
  return kind !== "listing" && !!viewerId && book.addedBy === viewerId;
}

chapterRoutes.get("/books/:id/chapters", async (c) => {
  const viewerId = c.get("session")?.id ?? null;
  return c.json(await bookChapterList(c.get("db"), c.env.MEDIA, viewerId, await bookOf(c)));
});

chapterRoutes.put("/books/:id/chapters", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseJson(c, setBookChaptersInput);
  return c.json(await setChapters(c.get("db"), c.env.MEDIA, session.id, await bookOf(c), input));
});

chapterRoutes.post("/books/:id/chapters/:chapterId/merge", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const { intoChapterId } = await parseJson(c, mergeChapterInput);
  return c.json(
    await mergeChapter(
      c.get("db"),
      c.env.MEDIA,
      session.id,
      await bookOf(c),
      c.req.param("chapterId"),
      intoChapterId,
    ),
  );
});

// "Done with this chapter". A listing has no text here, so anyone reading their own copy may mark its chapters.
chapterRoutes.put("/books/:id/chapters/:chapterId/finished", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const { includeEarlier } = await parseOptionalJson(c, finishChapterInput);
  const book = await bookOf(c);
  if (bookKind(book) !== "listing" && !mayOpen(book, session.id))
    throw errors.notFound("Book not found.");
  const chapters = await finishChapter(
    c.get("db"),
    session.id,
    book.id,
    c.req.param("chapterId"),
    includeEarlier ?? false,
    new Date(),
  );
  return c.json({ chapters });
});

// The book as one EPUB, for the phone. Packed from the stored files as it is sent; the ETag is the stored book's version.
chapterRoutes.get("/books/:id/file", async (c) => {
  const session = requireSession(c);
  const book = await bookOf(c);
  if (!c.env.MEDIA || !mayOpen(book, session.id)) throw errors.notFound("Book not found.");
  const file = await bookFile(c.env.MEDIA, book.slug);
  if (!file) throw errors.notFound("Book not found.");
  const etag = `"${file.version}"`;
  const headers = { ETag: etag, "Cache-Control": "private, no-cache" };
  if (c.req.header("If-None-Match") === etag) return c.body(null, 304, headers);
  return c.body(file.body(), 200, { ...headers, "Content-Type": "application/epub+zip" });
});

chapterRoutes.get("/listings", async (c) => {
  requireSession(c);
  const q = z
    .string()
    .max(200)
    .parse(c.req.query("q") ?? "");
  return c.json({ listings: await searchListings(c.get("db"), q) });
});

chapterRoutes.post("/listings", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseJson(c, createListingInput);
  return c.json(await createListing(c.get("db"), session.id, input), 201);
});

chapterRoutes.post("/listings/:id/copy", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  return c.json(await copyListing(c.get("db"), session.id, c.req.param("id")), 201);
});

/** The book storage, for an admin's catalog job. */
function adminStorage(c: Context<Env>): R2Bucket {
  requireAdmin(c);
  if (!c.env.MEDIA) throw errors.serviceUnavailable("Book storage is not set up.");
  return c.env.MEDIA;
}

// Fills the chapters of catalog books that have none yet, a few books a call: each book is read from storage file by file.
// Repeat with `after` set to the answer's `next` until `remaining` is 0. Safe to repeat: a filled book is never filled twice.
chapterRoutes.post("/admin/catalog/chapters/fill", rateLimit("write"), async (c) => {
  const media = adminStorage(c);
  const input = await parseOptionalJson(
    c,
    z.object({ limit: z.number().int().min(1).max(10).default(3), after: z.string().optional() }),
  );
  const result = await fillCatalogChapters(c.get("db"), media, input);
  await audit(c, "catalog.chapters.fill", {
    filled: result.filled.length,
    failed: result.failed.map((f) => f.slug),
    remaining: result.remaining,
  });
  return c.json(result);
});

// Gives the stored catalog books' contents their anchors, a few books a call; `undo` puts each manifest back as it was. Repeat with
// `after` set to the answer's `next` until it is null.
chapterRoutes.post("/admin/catalog/contents/refresh", rateLimit("write"), async (c) => {
  const media = adminStorage(c);
  const input = await parseOptionalJson(
    c,
    z.object({
      limit: z.number().int().min(1).max(20).default(10),
      after: z.string().optional(),
      undo: z.boolean().optional(),
    }),
  );
  const result = await refreshCatalogContents(c.get("db"), media, input);
  await audit(c, "catalog.contents.refresh", {
    undo: input.undo ?? false,
    changed: result.changed.length,
    failed: result.failed.map((f) => f.slug),
    remaining: result.remaining,
  });
  return c.json(result);
});
