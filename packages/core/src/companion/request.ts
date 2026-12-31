// What a companion request may draw on, worked out on the server from the reader's own records: the app sends a book, an action and
// at most a selection, never a chapter or a place. Every answer here comes through the gate, so no text of ours that a reader has not
// reached, and no book that does not allow AI, can reach the model. A selection is sent as the app gives it: words the reader chose,
// which open no more of the book.
import { eq } from "drizzle-orm";
import { chapterText } from "../domain/chapter-text";
import { ensureChapters, listChapters, storedBookReader } from "../domain/chapters";
import { finishedChapterIds, savedPlace } from "../domain/reader-chapters";
import { DomainError, domainErrors } from "../domain/errors";
import { bookAccess, mayOpenChapter, readGate } from "../domain/read-gate";
import type { Db } from "../db";
import type { Book } from "../repositories/catalog/books";
import { books } from "../schema";
import type { StructuredCaller } from "./client";
import { type DigestDeps, digestChapter, digestsFor } from "./digests";
import { fitReading, OPEN_CAP_CHARS } from "./reading";
import { type CompanionReading, NO_READING } from "./registry";

/** The actions that need nothing but the selection: a definition, a plain rewording and a translation. */
const SELECTION_ONLY = new Set(["word_lookup", "plain_english", "bilingual_paragraph"]);

/** How far past the saved place a selection may sit and still count as read: a few pages, in characters. */
const SELECTION_REACH = 6000;

export type ReadingRequest = {
  userId: string;
  book: Book;
  action: string;
  readId?: string;
  /** discussion_starter only: the chapter the leader's questions are for. */
  forChapterId?: string;
  /** discussion_starter only: the first chapter of a run that ends at forChapterId, for a meeting that discusses several. */
  fromChapterId?: string;
  selection?: { text: string } | null;
};

export type ReadingDeps = Omit<DigestDeps, "readText"> & { bucket: R2Bucket };

/** The stores' rule, and ours: nothing of a reader's goes to the model until they have agreed to it once (POST /companion/consent). */
export function agreedToAi(profile: { aiConsentAt: Date | null } | null | undefined): boolean {
  return !!profile?.aiConsentAt;
}

/** Null means yes for a classic and no for an upload, a release or a listing, until its uploader or writer says otherwise. */
export function aiAllowed(book: Pick<Book, "aiAllowed" | "sourceType">): boolean {
  return book.aiAllowed ?? book.sourceType === "catalog";
}

export async function readingFor(
  db: Db,
  deps: ReadingDeps,
  req: ReadingRequest,
): Promise<CompanionReading> {
  const { userId, book } = req;
  const access = await bookAccess(db, userId, book);
  if (!access) throw domainErrors.notFound("Book not found.");
  if (!aiAllowed(book)) throw domainErrors.forbidden("AI help is switched off for this book.");

  // The read only counts when it is a read of this book.
  const inRead = req.readId ? await readGate(db, userId, req.readId) : null;
  const gate = inRead?.bookId === book.id ? inRead : null;
  const leading = req.action === "discussion_starter";
  if (leading && !gate?.leads)
    throw domainErrors.forbidden("Only the people leading a read can draft its questions.");
  if (SELECTION_ONLY.has(req.action)) return NO_READING;

  const mayOpen = (id: string) => mayOpenChapter(access, id);
  const chapters = (await ensureChapters(db, deps.bucket, book)).filter(
    (c) => c.isBody && c.spans?.length,
  );
  const place = leading ? null : await savedPlace(db, userId, book.id);
  const current = leading
    ? chapters.find((c) => c.id === req.forChapterId)
    : chapters.find((c) => c.id === place?.chapter.id);
  if (leading && !current)
    throw domainErrors.validation("Choose the chapter the questions are for.");
  const first = (leading && chapters.find((c) => c.id === req.fromChapterId)) || current;
  if (current && first && first.position > current.position)
    throw domainErrors.validation(
      "Choose the chapters the questions are for, the first one first.",
    );

  // A reader's summaries are the chapters they finished; a leader's are every chapter before the one being prepared.
  const finished = leading ? null : await finishedChapterIds(db, userId, book.id);
  let before = chapters.filter(
    (c) =>
      c.id !== current?.id &&
      mayOpen(c.id) &&
      (finished ? finished.has(c.id) : c.position < (current?.position ?? 0)),
  );

  // Each file is read once a request, however many times its text is asked for.
  const stored = storedBookReader(deps.bucket, book.slug);
  const files = new Map<string, ReturnType<typeof stored>>();
  const read = (path: string) => {
    if (!files.has(path)) files.set(path, stored(path));
    return files.get(path)!;
  };
  const textOf = (c: { id: string }) =>
    chapterText(
      read,
      chapters.find((x) => x.id === c.id)!,
    );
  // A run of chapters: as many as fit go whole, the nearest first; the rest of the run stays among the summaries.
  const whole: { id: string; title: string; text: string }[] = [];
  if (leading && current && first && first.id !== current.id) {
    let room = OPEN_CAP_CHARS - (await textOf(current)).length;
    const run = before.filter((c) => c.position >= first.position).reverse();
    for (const c of run) {
      const text = await textOf(c);
      room -= text.length + c.title.length;
      if (room < 0) break;
      whole.unshift({ id: c.id, title: c.title, text });
    }
    before = before.filter((c) => !whole.some((w) => w.id === c.id));
  }
  const { digests, pending } = await digestsFor(db, { ...deps, readText: textOf }, book, before);
  // The rest are being made on the queue; the reader's quota is not touched and nothing half-informed is answered.
  if (pending) {
    throw new DomainError(
      "preparing",
      "Foxing is still reading the earlier chapters. Try again in a minute.",
      409,
    );
  }

  let text: string | null = null;
  if (current && mayOpen(current.id)) {
    text = await chapterText(read, current, { upTo: leading ? undefined : place! });
    // A selection can sit just past the last saved place, which trails the page by one save: the reader has plainly read that far.
    // Only that far: text further on is not taken on the app's word.
    const wanted = req.selection?.text.trim();
    if (wanted && !text.includes(wanted)) {
      const whole = await textOf(current);
      const end = whole.indexOf(wanted) + wanted.length;
      if (end >= wanted.length && end <= text.length + SELECTION_REACH) text = whole.slice(0, end);
    }
  }

  if (whole.length && current && text !== null)
    text = [...whole, { title: current.title, text }]
      .map((c) => `${c.title}\n\n${c.text}`)
      .join("\n\n");
  const shown = [...before, ...whole, ...(current && text !== null ? [current] : [])];
  const titles = new Map(shown.map((c) => [c.id, c.title]));
  const guidance = (gate?.chapters ?? []).filter(
    (c) => titles.has(c.chapterId) && c.intro?.trim() && gate!.answers(c.chapterId).guidance,
  );

  const unread = current
    ? chapters.filter((c) => c.position < current.position && !titles.has(c.id)).length
    : 0;
  return fitReading({
    unread,
    digests,
    open: current && text !== null ? { title: current.title, text } : null,
    ...(first && current && first.id !== current.id && { meetingFrom: first.title }),
    leaderNotes: guidance.map((g) => ({ chapter: titles.get(g.chapterId) ?? "", text: g.intro! })),
  });
}

/** The queue's side of a digest: one chapter, made unless it is already stored for this text or its book no longer allows AI. */
export async function digestQueuedChapter(
  db: Db,
  bucket: R2Bucket,
  caller: StructuredCaller,
  bookId: string,
  chapterId: string,
): Promise<void> {
  const [book] = await db.select().from(books).where(eq(books.id, bookId));
  const chapter = book && (await listChapters(db, book.id)).find((c) => c.id === chapterId);
  if (!book || !chapter || !aiAllowed(book)) return;
  const text = await chapterText(storedBookReader(bucket, book.slug), chapter);
  await digestChapter(db, caller, book, chapter, text);
}
