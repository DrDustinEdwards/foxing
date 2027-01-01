import { Hono } from "hono";
import {
  assertAllowed,
  catalogRepo,
  changeBookStatus,
  createGoalInput,
  createShelfInput,
  goalsRepo,
  importShelf,
  importShelfInput,
  libraryQuery,
  libraryRepo,
  logProgress,
  logProgressInput,
  setStatusInput,
  shelveElsewhere,
  shelveElsewhereInput,
  shelfBookInput,
  updateGoalInput,
  updateVocabularyInput,
  views,
  vocabularyRepo,
} from "@foxing/core";
import { errors } from "../error";
import { parseJson, requireSession } from "../http";
import { forReaderAlone } from "../middleware/connection";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const libraryRoutes = new Hono<Env>();

libraryRoutes.get("/library", async (c) => {
  const session = requireSession(c);
  const query = libraryQuery.parse(c.req.query());
  return c.json(await views.library(c.get("db"), session.id, query));
});

libraryRoutes.get("/library/statuses", async (c) => {
  const session = requireSession(c);
  return c.json(await libraryRepo.libraryStatuses(c.get("db"), session.id));
});

libraryRoutes.get("/library/:bookId", async (c) => {
  const session = requireSession(c);
  return c.json(await views.myBook(c.get("db"), session.id, c.req.param("bookId")));
});

libraryRoutes.put("/library/:bookId", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const { status } = await parseJson(c, setStatusInput);
  const userBook = await changeBookStatus(
    c.get("db"),
    { userId: session.id, timezone: c.get("profile")?.timezone },
    c.req.param("bookId"),
    status,
  );
  return c.json({ userBook });
});

// A place said by hand: in a book Foxing holds no text for, or the chapter reached in one read here. The answer is the book's state, as GET /library/:bookId gives it.
libraryRoutes.put("/library/:bookId/progress", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseJson(c, logProgressInput);
  const actor = { userId: session.id, timezone: c.get("profile")?.timezone };
  const fromApp = c.get("connectionId") !== undefined;
  await logProgress(c.get("db"), actor, c.req.param("bookId"), input, c.env.MEDIA, fromApp);
  return c.json(await views.myBook(c.get("db"), session.id, c.req.param("bookId")));
});

libraryRoutes.post("/library/import", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const { rows, clubId } = forReaderAlone(c, await parseJson(c, importShelfInput));
  return c.json(await importShelf(c.get("db"), c.env, session.id, rows, clubId));
});

// A book Foxing does not carry, by its Open Library work alone: the server reads the title, author, and cover there itself.
libraryRoutes.post("/library/elsewhere", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const book = await parseJson(c, shelveElsewhereInput);
  const actor = { userId: session.id, timezone: c.get("profile")?.timezone };
  return c.json(await shelveElsewhere(c.get("db"), c.env, actor, book), 201);
});

libraryRoutes.delete("/library/:bookId", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const ok = await libraryRepo.removeFromLibrary(c.get("db"), session.id, c.req.param("bookId"));
  return c.json({ ok });
});

libraryRoutes.get("/shelves", async (c) => {
  const session = requireSession(c);
  return c.json({ shelves: await views.shelves(c.get("db"), session.id) });
});

libraryRoutes.get("/shelves/:id", async (c) => {
  const session = requireSession(c);
  const detail = await views.shelfDetail(c.get("db"), session.id, c.req.param("id"));
  if (!detail) throw errors.notFound("Shelf not found.");
  return c.json(detail);
});

libraryRoutes.post("/shelves", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseJson(c, createShelfInput);
  if (input.isPublic) assertAllowed(input.name, input.description);
  const shelf = await libraryRepo.createShelf(c.get("db"), session.id, input);
  return c.json({ shelf }, 201);
});

libraryRoutes.delete("/shelves/:id", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const ok = await libraryRepo.deleteShelf(c.get("db"), session.id, c.req.param("id"));
  if (!ok) throw errors.notFound("Shelf not found.");
  return c.json({ ok });
});

libraryRoutes.post("/shelves/:id/books", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const { bookId } = await parseJson(c, shelfBookInput);
  if (!(await catalogRepo.getBookById(c.get("db"), bookId, session.id)))
    throw errors.notFound("Book not found.");
  const ok = await libraryRepo.addBookToShelf(c.get("db"), session.id, c.req.param("id"), bookId);
  if (!ok) throw errors.notFound("Shelf not found.");
  return c.json({ ok }, 201);
});

libraryRoutes.delete("/shelves/:id/books/:bookId", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const ok = await libraryRepo.removeBookFromShelf(
    c.get("db"),
    session.id,
    c.req.param("id"),
    c.req.param("bookId"),
  );
  if (!ok) throw errors.notFound("Shelf not found.");
  return c.json({ ok });
});

libraryRoutes.get("/goals", async (c) => {
  const session = requireSession(c);
  return c.json({ goals: await views.goals(c.get("db"), session.id) });
});

libraryRoutes.post("/goals", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseJson(c, createGoalInput);
  const goal = await goalsRepo.setGoal(c.get("db"), session.id, input);
  return c.json({ goal }, 201);
});

libraryRoutes.patch("/goals/:id", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseJson(c, updateGoalInput);
  const goal = await goalsRepo.updateGoal(c.get("db"), session.id, c.req.param("id"), input);
  if (!goal) throw errors.notFound("Goal not found.");
  return c.json({ goal });
});

libraryRoutes.delete("/goals/:id", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const ok = await goalsRepo.deleteGoal(c.get("db"), session.id, c.req.param("id"));
  if (!ok) throw errors.notFound("Goal not found.");
  return c.json({ ok });
});

libraryRoutes.get("/vocabulary", async (c) => {
  const session = requireSession(c);
  return c.json({ words: await views.vocabulary(c.get("db"), session.id) });
});

libraryRoutes.patch("/vocabulary/:id", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const { mastered } = await parseJson(c, updateVocabularyInput);
  const entry = await vocabularyRepo.setMastered(
    c.get("db"),
    session.id,
    c.req.param("id"),
    mastered,
  );
  if (!entry) throw errors.notFound("Word not found.");
  return c.json({ entry });
});

libraryRoutes.delete("/vocabulary/:id", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const ok = await vocabularyRepo.deleteWord(c.get("db"), session.id, c.req.param("id"));
  if (!ok) throw errors.notFound("Word not found.");
  return c.json({ ok });
});

libraryRoutes.get("/stats", async (c) => {
  const session = requireSession(c);
  return c.json(await views.stats(c.get("db"), session.id));
});

libraryRoutes.get("/streaks/me", async (c) => {
  const session = requireSession(c);
  return c.json({ streak: await views.streak(c.get("db"), session.id) });
});
