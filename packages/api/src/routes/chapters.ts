// A book's chapters: the list, the edits its owner makes, the reader's own record of each chapter, listings (a chapter list for a
// book Foxing holds no text for), and the book as one EPUB packed from the files the website reads.
import {
  bookAccess,
  bookChapterList,
  bookFile,
  bookKind,
  catalogRepo,
  createListing,
  createListingInput,
  releasesDomain,
  finishChapter,
  finishChapterInput,
  finishedChapterIds,
  searchListings,
  setBookChaptersInput,
  setChapters,
} from "@foxing/core";
import type { Context } from "hono";
import { Hono } from "hono";
import { errors } from "../error";
import { hasVersion, parseJson, parseOptionalJson, queryText, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const chapterRoutes = new Hono<Env>();

export async function bookOf(c: Context<Env>) {
  const book = await catalogRepo.getBookByIdOrSlug(
    c.get("db"),
    c.req.param("id") ?? "",
    c.get("session")?.id ?? null,
  );
  if (!book) throw errors.notFound("Book not found.");
  return book;
}

chapterRoutes.get("/books/:id/chapters", async (c) => {
  const viewerId = c.get("session")?.id ?? null;
  const db = c.get("db");
  const list = await bookChapterList(db, c.env.MEDIA, viewerId, await bookOf(c));
  const finished = viewerId ? [...(await finishedChapterIds(db, viewerId, list.bookId))] : [];
  return c.json({ ...list, finished });
});

chapterRoutes.put("/books/:id/chapters", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseJson(c, setBookChaptersInput);
  return c.json(await setChapters(c.get("db"), c.env.MEDIA, session.id, await bookOf(c), input));
});

// "Done with this chapter". A listing has no text here, so anyone reading their own copy may mark its chapters.
chapterRoutes.put("/books/:id/chapters/:chapterId/finished", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const { includeEarlier } = await parseOptionalJson(c, finishChapterInput);
  const book = await bookOf(c);
  if (bookKind(book) !== "listing" && !(await bookAccess(c.get("db"), session.id, book)))
    throw errors.notFound("Book not found.");
  const chapters = await finishChapter(
    c.get("db"),
    session.id,
    book.id,
    c.req.param("chapterId"),
    includeEarlier ?? false,
    new Date(),
  );
  // Every chapter of the book this reader has finished: the last chapter's finish is the book's only when all are.
  const finished = [...(await finishedChapterIds(c.get("db"), session.id, book.id))];
  return c.json({ chapters, finished });
});

// The book as one EPUB, for the phone. Packed from the stored files as it is sent; the ETag is the stored book's version. A viewer
// holding only some chapters of a release gets a book of those chapters.
chapterRoutes.get("/books/:id/file", rateLimit("read"), async (c) => {
  const session = requireSession(c);
  const book = await bookOf(c);
  const db = c.get("db");
  // A release is packed for each viewer from the chapters open to them; any other book goes whole or not at all.
  const file = !c.env.MEDIA
    ? null
    : bookKind(book) === "release"
      ? await releasesDomain.releaseBookFile(db, c.env.MEDIA, session.id, book)
      : (await bookAccess(db, session.id, book)) === "all"
        ? await bookFile(c.env.MEDIA, book.slug)
        : null;
  if (!file) throw errors.notFound("Book not found.");
  const etag = `"${file.version}"`;
  const headers = { ETag: etag, "Cache-Control": "private, no-cache" };
  if (hasVersion(c, etag)) return c.body(null, 304, headers);
  return c.body(file.body(), 200, { ...headers, "Content-Type": "application/epub+zip" });
});

chapterRoutes.get("/listings", rateLimit("read"), async (c) => {
  requireSession(c);
  return c.json({ listings: await searchListings(c.get("db"), queryText(c, "q") ?? "") });
});

chapterRoutes.post("/listings", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseJson(c, createListingInput);
  return c.json(await createListing(c.get("db"), session.id, input), 201);
});
