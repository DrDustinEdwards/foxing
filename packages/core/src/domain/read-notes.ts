import type { UpdateNoteInput } from "@foxing/types";
import type { QueuedNoteInput } from "../validators/notes";
// Notes on the gate. A note is private, or for the writer's close friends, or shared with one read, or public (classics only), never two. Everything a person sees
// of other people's notes is decided by readGate: the leaders' notes with the chapter's guidance, the group's once the chapter's
// talk is open to them. A person's own notes are never hidden from them.
import type * as W from "@foxing/types";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { inList, type Db } from "../db";
import * as catalogRepo from "../repositories/catalog";
import type { StructuredCaller } from "../companion/client";
import { noteVisibility } from "../enums";
import type { Annotation } from "../repositories/annotations";
import { getProfileSummaries, type Profile } from "../repositories/profiles";
import { reactionSummary } from "../repositories/reactions";
import { forgetHeld } from "../repositories/safety";
import { annotations, bookChapters } from "../schema";
import { bookKind, storedBookReader } from "./chapters";
import { bookFileText } from "./epub-chapters";
import { domainErrors } from "./errors";
import { bookAccess, readGate } from "./read-gate";
import { chapterAtLocator, locatorPlace } from "./reader-chapters";
import { changeHeld, queueHeld, mayScreen, screen } from "./screen";
import { normalizeText } from "./text";
import { assertAllowed, isAllowed } from "./word-filter";

type Book = NonNullable<Awaited<ReturnType<typeof catalogRepo.getBookById>>>;
type KeptPrivate = W.SaveNoteResult["keptPrivate"];

/** A row with a read is that read's; an old row that says club, with no read, is private. */
const visibilityOf = (row: Pick<Annotation, "clubId" | "visibility">): W.NoteVisibility =>
  row.clubId
    ? "read"
    : row.visibility === "public" || row.visibility === "friends"
      ? row.visibility
      : "private";

/** Rows as the notes every screen shows, with who wrote each, its likes and how many replies it has. */
export async function toReadNotes(
  db: Db,
  viewerId: string | null,
  rows: Annotation[],
): Promise<W.ReadNote[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [people, likes, replies] = await Promise.all([
    getProfileSummaries(
      db,
      rows.map((r) => r.userId),
    ),
    reactionSummary(db, "annotation", ids, viewerId),
    db
      .select({ parentId: annotations.parentId, n: sql<number>`count(*)` })
      .from(annotations)
      .where(
        and(
          inList(annotations.parentId, ids),
          // A reply its writer has since made private answers nobody.
          isNotNull(annotations.clubId),
          isNull(annotations.removedAt),
          isNull(annotations.heldAt),
        ),
      )
      .groupBy(annotations.parentId),
  ]);
  const replyCount = new Map(replies.map((r) => [r.parentId, r.n]));
  return rows.map((r) => ({
    id: r.id,
    type: r.type as W.NoteType,
    bookId: r.bookId,
    readId: r.clubId,
    chapterId: r.chapterId,
    locator: (r.locator as W.Locator | null) ?? null,
    quote: r.selectedText,
    body: r.body,
    color: r.color,
    visibility: visibilityOf(r),
    parentId: r.parentId,
    isPinned: r.isPinned,
    containsSpoilers: r.containsSpoilers,
    author: people.get(r.userId) ?? null,
    likeCount: likes.get(r.id)?.find((l) => l.kind === "like")?.count ?? 0,
    likedByMe: !!likes.get(r.id)?.some((l) => l.kind === "like" && l.mine),
    replyCount: replyCount.get(r.id) ?? 0,
    createdAt: r.createdAt.getTime(),
    updatedAt: r.updatedAt.getTime(),
    ...(r.heldAt ? { held: true } : {}),
  }));
}

// Saving

type Audience =
  | { visibility: "private" | "friends" | "public"; readId: null }
  | { visibility: "read"; readId: string };

/**
 * Whether this person may give a note this audience, by the gate. Online a refusal is an error; from a phone's queue (`queued`) the
 * note is kept, private, and the answer says why.
 */
async function settleAudience(
  db: Db,
  userId: string,
  note: { book: Book | null; chapterId: string | null; words: string[] },
  wanted: { visibility: W.NoteVisibility; readId?: string | null },
  queued: boolean,
): Promise<{ audience: Audience; keptPrivate: KeptPrivate }> {
  const privately = (why: NonNullable<KeptPrivate>, message: string, forbidden = true) => {
    if (!queued)
      throw forbidden ? domainErrors.forbidden(message) : domainErrors.validation(message);
    return { audience: { visibility: "private", readId: null } as Audience, keptPrivate: why };
  };
  if (wanted.visibility === "private")
    return { audience: { visibility: "private", readId: null }, keptPrivate: null };
  if (!queued) assertAllowed(...note.words);
  else if (!note.words.every(isAllowed))
    return privately("not_allowed", "That note cannot be shared.");

  // Close friends see the note inside the book, which each of them opens by their own right to it.
  if (wanted.visibility === "friends")
    return { audience: { visibility: "friends", readId: null }, keptPrivate: null };

  if (wanted.visibility === "public") {
    // A public note shows its quoted passage on a profile, so only a classic's text may go there.
    if (!note.book || bookKind(note.book) !== "classic")
      return privately("unknown_visibility", "Only notes on a classic can be public.", false);
    return { audience: { visibility: "public", readId: null }, keptPrivate: null };
  }

  if (!wanted.readId)
    return privately("unknown_visibility", "Say which read this note is for.", false);
  const gate = await readGate(db, userId, wanted.readId);
  if (!gate || !note.book || gate.bookId !== note.book.id) {
    if (!queued) throw domainErrors.notFound("Read not found.");
    return privately("seat_ended", "Read not found.");
  }
  if (!gate.seat) return privately("seat_ended", "You have no seat in this read.");
  if (!note.chapterId || !(gate.leads || gate.isOpen(note.chapterId)))
    return privately("chapter_closed", "This chapter is not open in this read yet.");
  // Open, and still no: the read was canceled, or a leader muted them.
  if (!gate.post) return privately("not_allowed", "You cannot write in this read.");
  return { audience: { visibility: "read", readId: wanted.readId }, keptPrivate: null };
}

/** A note queued on a phone before its writer agreed to the check that reads shared notes is kept, private; online they are asked. */
async function unlessAgreed(
  db: Db,
  by: Parameters<typeof mayScreen>[1],
  words: string[],
  settled: { audience: Audience; keptPrivate: KeptPrivate },
) {
  if (settled.audience.visibility === "private" || (await mayScreen(db, by, ...words)))
    return settled;
  return {
    audience: { visibility: "private", readId: null } as Audience,
    keptPrivate: "not_agreed" as const,
  };
}

function defaultVisibility(profile: Profile, book: Book | null): W.NoteVisibility {
  const usual = profile.visibility?.defaultAnnotation;
  if (usual === "friends") return "friends";
  return usual === "public" && book && bookKind(book) === "classic" ? "public" : "private";
}

/**
 * The words of a note that are the reader's own: what they wrote, the source they typed, and a quote unless the book holds it in the
 * file its position names. A quote and its position both come from the app, so the book is asked.
 */
async function ownWords(
  bucket: R2Bucket | undefined,
  book: Book | null,
  note: Pick<Annotation, "body" | "selectedText" | "sourceTitle" | "locator">,
): Promise<string[]> {
  const { body, selectedText: quote, sourceTitle } = note;
  const place = quote ? locatorPlace(note.locator) : null;
  const file =
    place && book && bucket ? await storedBookReader(bucket, book.slug)(place.href) : null;
  const isBooks = !!file && normalizeText(bookFileText(file)).includes(normalizeText(quote ?? ""));
  return [body, isBooks ? null : quote, sourceTitle].filter((words) => words != null);
}

/** The note a reply answers: one shared with a read, still there and not held. Whether the viewer may answer it is the gate's to say. */
async function replyTarget(db: Db, parentId: string): Promise<Annotation> {
  const [parent] = await db
    .select()
    .from(annotations)
    .where(
      and(eq(annotations.id, parentId), isNull(annotations.removedAt), isNull(annotations.heldAt)),
    );
  if (!parent?.clubId) throw domainErrors.notFound("That note is not there to answer.");
  return parent;
}

/**
 * The one way a note is saved, from the apps and from a phone's queue. The id comes from the app, so a note sent twice is saved once.
 * The server works out the chapter from the position; the app names one only when there is no position.
 */
export async function saveNote(
  db: Db,
  profile: Profile,
  input: QueuedNoteInput,
  opts: { queued?: boolean; bucket?: R2Bucket; now?: Date; screen?: StructuredCaller | null } = {},
): Promise<W.SaveNoteResult & { shared: { readId: string; chapterId: string } | null }> {
  const userId = profile.id;
  const done = async (row: Annotation, keptPrivate: KeptPrivate) => ({
    note: (await toReadNotes(db, userId, [row]))[0],
    keptPrivate,
    shared: row.clubId && row.chapterId ? { readId: row.clubId, chapterId: row.chapterId } : null,
  });
  const [stored] = await db.select().from(annotations).where(eq(annotations.id, input.id));
  if (stored) {
    if (stored.userId !== userId) throw domainErrors.conflict("That id is already in use.");
    return { ...(await done(stored, null)), shared: null };
  }

  // A reply queued on a phone whose note has gone since is kept as the reader's own private note.
  const parent = input.parentId
    ? await replyTarget(db, input.parentId).catch((err: unknown) => {
        if (opts.queued) return null;
        throw err;
      })
    : null;
  const lost = !!input.parentId && !parent;
  const bookId = parent?.bookId ?? input.bookId;
  const book = bookId ? await catalogRepo.getBookById(db, bookId, userId) : null;
  if (bookId && !book) throw domainErrors.notFound("Book not found.");
  // A private note is allowed wherever the reader may open the text; a listing has no text here, so it is anyone's to keep notes on.
  // A note queued on a phone is the reader's own words: it is kept, private, even if the book has since closed to them.
  const shut = !!book && bookKind(book) !== "listing" && !(await bookAccess(db, userId, book));
  if (shut && !opts.queued) throw domainErrors.notFound("Book not found.");

  let chapterId = parent?.chapterId ?? null;
  if (!parent && book && input.locator)
    chapterId = (await chapterAtLocator(db, book, input.locator, opts.bucket))?.chapter.id ?? null;
  else if (!parent && book && input.chapterId) {
    const [named] = await db
      .select({ id: bookChapters.id })
      .from(bookChapters)
      .where(and(eq(bookChapters.id, input.chapterId), eq(bookChapters.bookId, book.id)));
    if (!named) throw domainErrors.validation("That chapter is not in this book.");
    chapterId = named.id;
  }

  // An app from before the rebuild may still queue "club": the note is kept, private.
  const known = noteVisibility.safeParse(input.visibility ?? "private").success;
  const asked = known ? (input.visibility as W.NoteVisibility | undefined) : "private";
  const wanted = parent
    ? { visibility: "read" as const, readId: parent.clubId }
    : {
        visibility: lost ? "private" : (asked ?? defaultVisibility(profile, book)),
        readId: known ? input.readId : undefined,
      };
  const quote = input.quote ?? input.locator?.text?.highlight ?? null;
  const text = {
    body: input.body ?? null,
    selectedText: quote,
    sourceTitle: input.sourceTitle ?? null,
    locator: input.locator ?? null,
  };
  const words = wanted.visibility === "private" ? [] : await ownWords(opts.bucket, book, text);
  let { audience, keptPrivate } = await settleAudience(
    db,
    userId,
    { book, chapterId, words },
    wanted,
    opts.queued ?? false,
  );
  if (lost) keptPrivate = "not_allowed";
  // A reply is to the group: it needs the chapter's talk to be open to its writer as well.
  if (parent && audience.readId) {
    const gate = await readGate(db, userId, audience.readId);
    if (!chapterId || !gate?.answers(chapterId).group) {
      if (!opts.queued) throw domainErrors.forbidden("Finish the chapter to join its talk.");
      audience = { visibility: "private", readId: null };
      keptPrivate = "chapter_closed";
    }
  }

  const by = { userId, screen: opts.screen };
  if (opts.queued)
    ({ audience, keptPrivate } = await unlessAgreed(db, by, words, { audience, keptPrivate }));
  const hold = audience.visibility === "private" ? null : await screen(db, by, ...words);
  const now = opts.now ?? new Date();
  await db
    .insert(annotations)
    .values({
      id: input.id,
      userId,
      type: input.type,
      bookId: book?.id ?? null,
      clubId: audience.readId,
      ...text,
      normalizedText: quote ? normalizeText(quote) : null,
      color: input.color ?? null,
      chapterId,
      visibility: audience.visibility,
      containsSpoilers: input.containsSpoilers ?? false,
      parentId: parent?.id ?? null,
      heldAt: hold?.at ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
  const [row] = await db
    .select()
    .from(annotations)
    .where(and(eq(annotations.id, input.id), eq(annotations.userId, userId)));
  if (!row) throw domainErrors.conflict("That id is already in use.");
  await queueHeld(db, userId, row.heldAt ? hold : null, {
    type: "annotation",
    id: row.id,
    readId: row.clubId,
    text: words.join("\n"),
  });
  return done(row, known ? keptPrivate : "unknown_visibility");
}

/** The writer changes their own note. Sharing it, or changing what a shared note says, goes back through the gate and the filter. */
export async function updateNote(
  db: Db,
  userId: string,
  id: string,
  input: UpdateNoteInput,
  opts: { queued?: boolean; bucket?: R2Bucket; now?: Date; screen?: StructuredCaller | null } = {},
): Promise<(W.SaveNoteResult & { shared: { readId: string; chapterId: string } | null }) | null> {
  const [before] = await db
    .select()
    .from(annotations)
    .where(
      and(
        eq(annotations.id, id),
        eq(annotations.userId, userId),
        // One a leader took down is not its writer's to change.
        isNull(annotations.removedAt),
      ),
    );
  if (!before) return null;
  const visibility = input.visibility ?? visibilityOf(before);
  const body = input.body === undefined ? before.body : input.body;
  const book = before.bookId ? await catalogRepo.getBookById(db, before.bookId, userId) : null;
  // A change of color or of the spoiler mark leaves who sees the note, and what it says, as they were: nothing to ask the gate.
  const same = input.body === undefined && input.visibility === undefined && !input.readId;
  const words =
    same || visibility === "private" ? [] : await ownWords(opts.bucket, book, { ...before, body });
  let { audience, keptPrivate } = same
    ? {
        audience: { visibility, readId: before.clubId } as Audience,
        keptPrivate: null as KeptPrivate,
      }
    : await settleAudience(
        db,
        userId,
        { book, chapterId: before.chapterId, words },
        { visibility, readId: input.readId ?? before.clubId },
        opts.queued ?? false,
      );
  // The screen reads a note on its way out of private and when a shared note's words change. One it already holds stays held.
  const asks =
    !same && !before.heldAt && (input.body !== undefined || visibilityOf(before) === "private");
  const by = { userId, screen: opts.screen };
  if (asks && opts.queued)
    ({ audience, keptPrivate } = await unlessAgreed(db, by, words, { audience, keptPrivate }));
  const shared = audience.visibility !== "private";
  const hold = shared && asks ? await screen(db, by, ...words) : null;
  const [row] = await db
    .update(annotations)
    .set({
      // Written only when named, so a change of color cannot put back words edited since the note was read.
      ...(input.body === undefined ? {} : { body }),
      heldAt: shared ? (hold?.at ?? before.heldAt) : null,
      ...(input.color === undefined ? {} : { color: input.color }),
      ...(input.containsSpoilers === undefined ? {} : { containsSpoilers: input.containsSpoilers }),
      visibility: audience.visibility,
      clubId: audience.readId,
      // A pin is the leaders' mark on a shared note, and a reply answers a note of its read: neither follows the note out of it.
      ...(audience.readId === before.clubId ? {} : { isPinned: false, parentId: null }),
      updatedAt: opts.now ?? new Date(),
    })
    .where(eq(annotations.id, id))
    .returning();
  await queueHeld(db, userId, hold, {
    type: "annotation",
    id,
    readId: row.clubId,
    text: words.join("\n"),
  });
  // A change that leaves the words as they were leaves what the person answering reads as it was too.
  if (!same) await changeHeld(db, userId, "annotation", before, { shared, text: words.join("\n") });
  return {
    note: (await toReadNotes(db, userId, [row]))[0],
    keptPrivate,
    shared: row.clubId && row.chapterId ? { readId: row.clubId, chapterId: row.chapterId } : null,
  };
}

/** Cuts other readers' answers loose from a note of this writer's, or from all of them, before it goes: a deleted note takes its answers with it. */
export const keepReplies = (db: Db, writerId: string, noteId?: string) =>
  db
    .update(annotations)
    .set({ parentId: null, updatedAt: new Date() })
    .where(
      sql`user_id <> ${writerId} AND parent_id IN (SELECT gone.id FROM annotations gone WHERE gone.user_id = ${writerId} AND gone.id = ${noteId ?? sql`gone.id`})`,
    );

/** A shared note with the gate of its read for this viewer; null when it is not shared, or gone. */
async function sharedNote(db: Db, viewerId: string, id: string) {
  const [note] = await db
    .select()
    .from(annotations)
    .where(and(eq(annotations.id, id), isNull(annotations.removedAt)));
  if (!note?.clubId) return null;
  const gate = await readGate(db, viewerId, note.clubId);
  return gate ? { note, gate } : null;
}

/**
 * The writer deletes their own note, and the answers other readers wrote under it stay as notes of their own. A leader takes down a
 * shared one, which keeps the row and who removed it.
 */
export async function removeNote(
  db: Db,
  userId: string,
  id: string,
  reason?: string,
): Promise<{ readId: string; chapterId: string } | null> {
  const [, [own]] = await db.batch([
    keepReplies(db, userId, id),
    db
      .delete(annotations)
      .where(and(eq(annotations.id, id), eq(annotations.userId, userId)))
      .returning({
        readId: annotations.clubId,
        chapterId: annotations.chapterId,
        heldAt: annotations.heldAt,
      }),
  ]);
  if (own) await forgetHeld(db, "annotation", { id, heldAt: own.heldAt });
  if (own)
    return own.readId && own.chapterId ? { readId: own.readId, chapterId: own.chapterId } : null;
  const found = await sharedNote(db, userId, id);
  if (!found?.gate.leads) throw domainErrors.notFound("Note not found.");
  await db
    .update(annotations)
    .set({ removedAt: new Date(), removedBy: userId, removedReason: reason ?? null })
    .where(eq(annotations.id, id));
  await forgetHeld(db, "annotation", found.note);
  const { clubId, chapterId } = found.note;
  return clubId && chapterId ? { readId: clubId, chapterId } : null;
}

export async function pinNote(
  db: Db,
  userId: string,
  id: string,
  on: boolean,
): Promise<{ readId: string; chapterId: string } | null> {
  const found = await sharedNote(db, userId, id);
  if (!found?.gate.leads) throw domainErrors.notFound("Note not found.");
  await db.update(annotations).set({ isPinned: on }).where(eq(annotations.id, id));
  const { clubId, chapterId } = found.note;
  return clubId && chapterId ? { readId: clubId, chapterId } : null;
}
