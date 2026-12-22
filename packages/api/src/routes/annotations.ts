// Notes and the reading position. Thin handlers: session, validate, call core, where the gate decides who a note is shown to and
// who may share one; then tell the read's open screens that a chapter's notes changed, by id only.
import type { Context } from "hono";
import { Hono } from "hono";
import {
  bookNotes,
  catalogRepo,
  libraryRepo,
  maySeeBook,
  myNotes,
  pinInput,
  pinNote,
  recordPlace,
  removeInput,
  removeNote,
  saveNote,
  saveNoteInput,
  saveProgressInput,
  type AnnotationType,
  annotationTypeValues,
  updateNote,
  updateNoteInput,
} from "@foxing/core";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { errors } from "../error";
import { parseJson, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const annotationRoutes = new Hono<Env>();

/** The D1 write stands whether or not the room hears of it. */
async function noteChanged(c: Context<Env>, at: { readId: string; chapterId: string } | null) {
  if (!at) return;
  try {
    await c.get("hub").broadcast(at.readId, { t: "note", chapterId: at.chapterId });
  } catch (err) {
    logEvent("read_broadcast_failed", { read_id: at.readId, error: err }, { level: "error" });
  }
}

// The reader's layers for one book. Signed out: the passages many readers marked on a classic, nothing else.
annotationRoutes.get("/books/:id/notes", async (c) => {
  const db = c.get("db");
  const viewerId = c.get("session")?.id ?? null;
  const book = await catalogRepo.getBookById(db, c.req.param("id"));
  if (!book || !(await maySeeBook(db, viewerId, book))) throw errors.notFound("Book not found.");
  return c.json(
    await bookNotes(db, viewerId, book, {
      read: c.req.query("read") || undefined,
      chapter: c.req.query("chapter") || undefined,
      cursor: c.req.query("cursor") || undefined,
    }),
  );
});

annotationRoutes.get("/annotations", async (c) => {
  const session = requireSession(c);
  const types = (c.req.query("types") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter((t): t is AnnotationType => (annotationTypeValues as readonly string[]).includes(t));
  return c.json(
    await myNotes(c.get("db"), session.id, { types, cursor: c.req.query("cursor") || undefined }),
  );
});

annotationRoutes.post("/annotations", rateLimit("write"), async (c) => {
  requireSession(c);
  const profile = c.get("profile");
  if (!profile) throw errors.forbidden("Complete your profile to save notes.");
  const input = await parseJson(c, saveNoteInput);
  const { shared, ...result } = await saveNote(c.get("db"), profile, input, {
    bucket: c.env.MEDIA,
  });
  await noteChanged(c, shared);
  return c.json(result, 201);
});

annotationRoutes.patch("/annotations/:id", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseJson(c, updateNoteInput);
  const saved = await updateNote(c.get("db"), session.id, c.req.param("id"), input);
  if (!saved) throw errors.notFound("Note not found.");
  const { shared, ...result } = saved;
  await noteChanged(c, shared);
  return c.json(result);
});

// Its writer deletes it; a leader takes a shared one down, and may say why. The body is optional.
annotationRoutes.delete("/annotations/:id", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const body = removeInput.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) throw errors.validation("That reason is too long.");
  await noteChanged(
    c,
    await removeNote(c.get("db"), session.id, c.req.param("id"), body.data.reason),
  );
  return c.json({ ok: true });
});

annotationRoutes.put("/annotations/:id/pin", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const { on } = await parseJson(c, pinInput);
  await noteChanged(c, await pinNote(c.get("db"), session.id, c.req.param("id"), on));
  return c.json({ ok: true });
});

// Save reading position; the first write starts the book (status reading). The answer says which chapters this position reached or
// finished, so the reader can open their talk without asking again.
annotationRoutes.put("/books/:bookId/progress", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const body = await parseJson(c, saveProgressInput.omit({ bookId: true }));
  const db = c.get("db");
  const book = await catalogRepo.getBookById(db, c.req.param("bookId"));
  if (!book || !(await maySeeBook(db, session.id, book))) throw errors.notFound("Book not found.");
  const userBook = await libraryRepo.upsertProgress(db, session.id, { ...body, bookId: book.id });
  const chapters = await recordPlace(db, session.id, book, body.locator, new Date(), c.env.MEDIA);
  return c.json({ progressPct: userBook.progressPct, chapters });
});
