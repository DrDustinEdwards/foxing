// Notes on the gate. A note is private, or shared with one read, or public (classics only), never two. Everything a person sees
// of other people's notes is decided by readGate: the leaders' notes with the chapter's guidance, the group's once the chapter's
// talk is open to them. A person's own notes are never hidden from them.
import type * as W from "@foxing/types";
import { decodeCursor, encodeCursor, olderThan } from "@dustinedwards/site-runtime/d1";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { inList, type Db } from "../db";
import * as catalogRepo from "../repositories/catalog";
import type { Annotation } from "../repositories/annotations";
import { getProfileSummaries, type Profile } from "../repositories/profiles";
import { likeSummary } from "../repositories/reactions";
import * as readerSocial from "../repositories/reader-social";
import { notBlocked } from "../repositories/safety";
import { annotations, bookChapters, books, clubMembers } from "../schema";
import type { SaveNoteInput, UpdateNoteInput } from "../validators/notes";
import { hrefKey } from "./chapter-position";
import { bookKind } from "./chapters";
import { domainErrors } from "./errors";
import { canModerate, holdsSeat } from "./membership";
import { bookAccess, readGate, type ReadGate } from "./read-gate";
import { chapterAtLocator, locatorPlace } from "./reader-chapters";
import { normalizeText } from "./text";
import { assertAllowed, isAllowed } from "./word-filter";
import type { ClubMemberRole } from "../enums";

type Book = NonNullable<Awaited<ReturnType<typeof catalogRepo.getBookById>>>;
type KeptPrivate = W.SaveNoteResult["keptPrivate"];

const PAGE = 50;
/** A chapter page shows this many of the group's notes at most in one go; book order needs them all in hand. */
const CHAPTER_NOTES_LIMIT = 500;

/** Old rows say friends or club; a note is now private, in one read, or public. */
const visibilityOf = (row: Pick<Annotation, "clubId" | "visibility">): W.NoteVisibility =>
  row.clubId ? "read" : row.visibility === "public" ? "public" : "private";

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
    likeSummary(db, "annotation", ids, viewerId),
    db
      .select({ parentId: annotations.parentId, n: sql<number>`count(*)` })
      .from(annotations)
      .where(and(inList(annotations.parentId, ids), isNull(annotations.removedAt)))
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
    likeCount: likes.get(r.id)?.likeCount ?? 0,
    likedByMe: likes.get(r.id)?.likedByMe ?? false,
    replyCount: replyCount.get(r.id) ?? 0,
    createdAt: r.createdAt.getTime(),
    updatedAt: r.updatedAt.getTime(),
  }));
}

// Saving

type Audience =
  | { visibility: "private" | "public"; readId: null }
  | { visibility: "read"; readId: string };

/**
 * Whether this person may give a note this audience, by the gate. Online a refusal is an error; from a phone's queue (`queued`) the
 * note is kept, private, and the answer says why.
 */
async function settleAudience(
  db: Db,
  userId: string,
  note: { book: Book | null; chapterId: string | null; body: string | null | undefined },
  wanted: { visibility: W.NoteVisibility; readId?: string | null },
  queued: boolean,
): Promise<{ audience: Audience; keptPrivate: KeptPrivate }> {
  const privately = (why: NonNullable<KeptPrivate>, message: string, forbidden = true) => {
    if (!queued) throw forbidden ? domainErrors.forbidden(message) : domainErrors.validation(message);
    return { audience: { visibility: "private", readId: null } as Audience, keptPrivate: why };
  };
  if (wanted.visibility === "private")
    return { audience: { visibility: "private", readId: null }, keptPrivate: null };
  if (!queued) assertAllowed(note.body);
  else if (!isAllowed(note.body ?? null))
    return privately("not_allowed", "That note cannot be shared.");

  if (wanted.visibility === "public") {
    // A public note shows its quoted passage on a profile, so only a classic's text may go there.
    if (!note.book || bookKind(note.book) !== "classic")
      return privately("unknown_visibility", "Only notes on a classic can be public.", false);
    return { audience: { visibility: "public", readId: null }, keptPrivate: null };
  }

  if (!wanted.readId) throw domainErrors.validation("Say which read this note is for.");
  const gate = await readGate(db, userId, wanted.readId);
  if (!gate || !note.book || gate.bookId !== note.book.id)
    throw domainErrors.notFound("Read not found.");
  if (!gate.seat) return privately("seat_ended", "You have no seat in this read.");
  if (!note.chapterId || !gate.answers(note.chapterId).write)
    return privately("chapter_closed", "This chapter is not open in this read yet.");
  return { audience: { visibility: "read", readId: wanted.readId }, keptPrivate: null };
}

function defaultVisibility(profile: Profile, book: Book | null): W.NoteVisibility {
  const wantsPublic = profile.visibility?.defaultAnnotation === "public";
  return wantsPublic && book && bookKind(book) === "classic" ? "public" : "private";
}

/** The note a reply answers, when the viewer may answer it: one shared with a read they hold a seat in. */
async function replyTarget(db: Db, parentId: string): Promise<Annotation> {
  const [parent] = await db
    .select()
    .from(annotations)
    .where(and(eq(annotations.id, parentId), isNull(annotations.removedAt)));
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
  input: SaveNoteInput,
  opts: { queued?: boolean; bucket?: R2Bucket; now?: Date } = {},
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

  const parent = input.parentId ? await replyTarget(db, input.parentId) : null;
  const bookId = parent?.bookId ?? input.bookId;
  const book = bookId ? await catalogRepo.getBookById(db, bookId) : null;
  if (bookId && !book) throw domainErrors.notFound("Book not found.");
  // A private note is allowed wherever the reader may open the text; a listing has no text here, so it is anyone's to keep notes on.
  if (book && bookKind(book) !== "listing" && !(await bookAccess(db, userId, book)))
    throw domainErrors.notFound("Book not found.");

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

  const wanted = parent
    ? { visibility: "read" as const, readId: parent.clubId }
    : { visibility: input.visibility ?? defaultVisibility(profile, book), readId: input.readId };
  if (wanted.visibility !== "read" && input.readId)
    throw domainErrors.validation("Only a note shared with a read names one.");
  const { audience, keptPrivate } = await settleAudience(
    db,
    userId,
    { book, chapterId, body: input.body },
    wanted,
    opts.queued ?? false,
  );
  // A reply is to the group: it needs the chapter's talk to be open to its writer as well.
  if (parent && audience.readId) {
    const gate = await readGate(db, userId, audience.readId);
    if (!chapterId || !gate?.answers(chapterId).group)
      throw domainErrors.forbidden("Finish the chapter to join its talk.");
  }

  const quote = input.quote ?? input.locator?.text?.highlight ?? null;
  const now = opts.now ?? new Date();
  await db
    .insert(annotations)
    .values({
      id: input.id,
      userId,
      type: input.type,
      bookId: book?.id ?? null,
      clubId: audience.readId,
      locator: input.locator ?? null,
      selectedText: quote,
      normalizedText: quote ? normalizeText(quote) : null,
      body: input.body ?? null,
      color: input.color ?? null,
      chapterId,
      sourceTitle: input.sourceTitle ?? null,
      visibility: audience.visibility,
      containsSpoilers: input.containsSpoilers ?? false,
      parentId: parent?.id ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
  const [row] = await db
    .select()
    .from(annotations)
    .where(and(eq(annotations.id, input.id), eq(annotations.userId, userId)));
  if (!row) throw domainErrors.conflict("That id is already in use.");
  return done(row, keptPrivate);
}

/** The writer changes their own note. Sharing it, or changing what a shared note says, goes back through the gate and the filter. */
export async function updateNote(
  db: Db,
  userId: string,
  id: string,
  input: UpdateNoteInput,
  opts: { queued?: boolean; now?: Date } = {},
): Promise<(W.SaveNoteResult & { shared: { readId: string; chapterId: string } | null }) | null> {
  const [before] = await db
    .select()
    .from(annotations)
    .where(and(eq(annotations.id, id), eq(annotations.userId, userId)));
  if (!before) return null;
  const visibility = input.visibility ?? visibilityOf(before);
  const body = input.body === undefined ? before.body : input.body;
  const book = before.bookId ? await catalogRepo.getBookById(db, before.bookId) : null;
  const { audience, keptPrivate } = await settleAudience(
    db,
    userId,
    { book, chapterId: before.chapterId, body },
    { visibility, readId: input.readId ?? before.clubId },
    opts.queued ?? false,
  );
  const [row] = await db
    .update(annotations)
    .set({
      body,
      ...(input.color === undefined ? {} : { color: input.color }),
      ...(input.containsSpoilers === undefined ? {} : { containsSpoilers: input.containsSpoilers }),
      visibility: audience.visibility,
      clubId: audience.readId,
      // A pin is the leaders' mark on a shared note; it does not follow the note out of the read.
      ...(audience.readId === before.clubId ? {} : { isPinned: false }),
      updatedAt: opts.now ?? new Date(),
    })
    .where(eq(annotations.id, id))
    .returning();
  return {
    note: (await toReadNotes(db, userId, [row]))[0],
    keptPrivate,
    shared: row.clubId && row.chapterId ? { readId: row.clubId, chapterId: row.chapterId } : null,
  };
}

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

/** The writer deletes their own note; a leader takes down a shared one, which keeps the row and who removed it. */
export async function removeNote(
  db: Db,
  userId: string,
  id: string,
  reason?: string,
): Promise<{ readId: string; chapterId: string } | null> {
  const [own] = await db
    .delete(annotations)
    .where(and(eq(annotations.id, id), eq(annotations.userId, userId)))
    .returning({ readId: annotations.clubId, chapterId: annotations.chapterId });
  if (own) return own.readId && own.chapterId ? { readId: own.readId, chapterId: own.chapterId } : null;
  const found = await sharedNote(db, userId, id);
  if (!found?.gate.leads) throw domainErrors.notFound("Note not found.");
  await db
    .update(annotations)
    .set({ removedAt: new Date(), removedBy: userId, removedReason: reason ?? null })
    .where(eq(annotations.id, id));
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

// Reading

/** The people leading a read: their shared notes are the chapter's guidance. */
async function leaderIds(db: Db, readId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: clubMembers.userId, role: clubMembers.role, status: clubMembers.status })
    .from(clubMembers)
    .where(eq(clubMembers.clubId, readId));
  return rows
    .filter((m) => holdsSeat(m.status) && canModerate(m.role as ClubMemberRole))
    .map((m) => m.userId);
}

/** Where a note sits in its chapter: by the chapter's pieces, then how far down the file. A note with no position comes last. */
function inBookOrder(rows: Annotation[], spans: { href: string }[] | null): Annotation[] {
  const fileAt = new Map((spans ?? []).map((s, i) => [hrefKey(s.href), i]));
  const place = (r: Annotation): [number, number] => {
    const at = locatorPlace(r.locator);
    return at ? [fileAt.get(hrefKey(at.href)) ?? Infinity, at.progression ?? 0] : [Infinity, 0];
  };
  return rows
    .map((row) => ({ row, at: place(row) }))
    .sort(
      (a, b) =>
        a.at[0] - b.at[0] ||
        a.at[1] - b.at[1] ||
        a.row.createdAt.getTime() - b.row.createdAt.getTime(),
    )
    .map((x) => x.row);
}

/** The notes shared with a read in some chapters, the viewer's blocks applied. Replies are read with their note, not here. */
function sharedIn(db: Db, viewerId: string | null, readId: string, chapterIds: string[]) {
  return db
    .select()
    .from(annotations)
    .where(
      and(
        eq(annotations.clubId, readId),
        inList(annotations.chapterId, chapterIds),
        isNull(annotations.removedAt),
        isNull(annotations.parentId),
        notBlocked(db, viewerId, annotations.userId),
      ),
    )
    .orderBy(desc(annotations.isPinned), asc(annotations.createdAt))
    .limit(CHAPTER_NOTES_LIMIT);
}

/**
 * One chapter's shared notes as the gate allows this viewer: the leaders' with the guidance, the group's once its talk is open to
 * them, in book order with pinned notes first. `group` is a page; pass its `nextCursor` back for the next.
 */
export async function chapterNotes(
  db: Db,
  viewerId: string,
  gate: ReadGate,
  chapterId: string,
  cursor?: string,
): Promise<{ leader: W.ReadNote[] | null; group: W.ReadNotesPage | null }> {
  const answers = gate.answers(chapterId);
  if (!answers.guidance) return { leader: null, group: null };
  const [rows, leaders, [chapter]] = await Promise.all([
    sharedIn(db, viewerId, gate.readId, [chapterId]),
    leaderIds(db, gate.readId),
    db
      .select({ spans: bookChapters.spans })
      .from(bookChapters)
      .where(eq(bookChapters.id, chapterId)),
  ]);
  const ordered = (list: Annotation[]) => [
    ...inBookOrder(
      list.filter((r) => r.isPinned),
      chapter?.spans ?? null,
    ),
    ...inBookOrder(
      list.filter((r) => !r.isPinned),
      chapter?.spans ?? null,
    ),
  ];
  const byLeader = ordered(rows.filter((r) => leaders.includes(r.userId)));
  const leader = cursor ? [] : await toReadNotes(db, viewerId, byLeader);
  if (!answers.group) return { leader, group: null };
  const byGroup = ordered(rows.filter((r) => !leaders.includes(r.userId)));
  const from = cursor ? Math.max(0, Number.parseInt(cursor, 10) || 0) : 0;
  const page = byGroup.slice(from, from + PAGE);
  return {
    leader,
    group: {
      notes: await toReadNotes(db, viewerId, page),
      nextCursor: from + PAGE < byGroup.length ? String(from + PAGE) : null,
    },
  };
}

/** The answers to one shared note, oldest first, for whoever may see the group's talk in its chapter. */
export async function noteReplies(db: Db, viewerId: string, noteId: string): Promise<W.ReadNote[]> {
  const found = await sharedNote(db, viewerId, noteId);
  const chapterId = found?.note.chapterId;
  if (!found || !chapterId || !found.gate.answers(chapterId).group)
    throw domainErrors.notFound("Note not found.");
  const rows = await db
    .select()
    .from(annotations)
    .where(
      and(
        eq(annotations.parentId, noteId),
        isNull(annotations.removedAt),
        notBlocked(db, viewerId, annotations.userId),
      ),
    )
    .orderBy(asc(annotations.createdAt))
    .limit(CHAPTER_NOTES_LIMIT);
  return toReadNotes(db, viewerId, rows);
}

/** The viewer's own notes in a book, or in one chapter of it. Their own are never hidden from them. */
export async function myBookNotes(
  db: Db,
  userId: string,
  bookId: string,
  chapterId?: string,
): Promise<W.ReadNote[]> {
  const rows = await db
    .select()
    .from(annotations)
    .where(
      and(
        eq(annotations.userId, userId),
        eq(annotations.bookId, bookId),
        chapterId ? eq(annotations.chapterId, chapterId) : undefined,
      ),
    )
    .orderBy(asc(annotations.createdAt));
  return toReadNotes(db, userId, rows);
}

/**
 * The reader's layers for a book: their own notes; with `read`, the leaders' and the group's from the chapters the gate opens to
 * them, newest first, a page at a time; and on a classic the passages many readers marked. `mine` and `popular` come with the first
 * page only.
 */
export async function bookNotes(
  db: Db,
  viewerId: string | null,
  book: Book,
  query: { read?: string; chapter?: string; cursor?: string },
): Promise<W.BookNotes> {
  const first = !query.cursor;
  const classic = bookKind(book) === "classic";
  const [mine, popular] = await Promise.all([
    first && viewerId ? myBookNotes(db, viewerId, book.id, query.chapter) : [],
    first && classic ? readerSocial.popularHighlights(db, book.id) : [],
  ]);
  const out: W.BookNotes = { mine, leader: [], group: [], popular, nextCursor: null };
  if (!viewerId || !query.read) return out;
  const gate = await readGate(db, viewerId, query.read);
  if (!gate || gate.bookId !== book.id) throw domainErrors.notFound("Read not found.");
  const inScope = gate.chapters
    .map((c) => c.chapterId)
    .filter((id) => !query.chapter || id === query.chapter);
  const guided = inScope.filter((id) => gate.answers(id).guidance);
  if (guided.length === 0) return out;
  const open = new Set(inScope.filter((id) => gate.answers(id).group));
  const leaders = await leaderIds(db, gate.readId);
  const after = decodeCursor(query.cursor);
  const rows = await db
    .select()
    .from(annotations)
    .where(
      and(
        eq(annotations.clubId, gate.readId),
        inList(annotations.chapterId, guided),
        isNull(annotations.removedAt),
        isNull(annotations.parentId),
        ne(annotations.userId, viewerId),
        // The leaders' notes come with the guidance; anyone else's only where the group's talk is open.
        or(
          leaders.length > 0 ? inArray(annotations.userId, leaders) : undefined,
          open.size > 0 ? inList(annotations.chapterId, [...open]) : undefined,
        ),
        after ? olderThan(annotations.createdAt, annotations.id, new Date(after.at), after.id) : undefined,
        notBlocked(db, viewerId, annotations.userId),
      ),
    )
    .orderBy(desc(annotations.createdAt), desc(annotations.id))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  const notes = await toReadNotes(db, viewerId, page);
  out.leader = notes.filter((n) => n.author && leaders.includes(n.author.id));
  out.group = notes.filter((n) => !n.author || !leaders.includes(n.author.id));
  const last = page[page.length - 1];
  out.nextCursor = rows.length > PAGE ? encodeCursor(last.createdAt.getTime(), last.id) : null;
  return out;
}

/** The reader's own notes across every book, newest first. */
export async function myNotes(
  db: Db,
  userId: string,
  query: { types?: W.NoteType[]; cursor?: string },
): Promise<W.MyNotesPage> {
  const after = decodeCursor(query.cursor);
  const rows = await db
    .select({ note: annotations, book: books, chapterTitle: bookChapters.title })
    .from(annotations)
    .leftJoin(books, eq(books.id, annotations.bookId))
    .leftJoin(bookChapters, eq(bookChapters.id, annotations.chapterId))
    .where(
      and(
        eq(annotations.userId, userId),
        query.types?.length ? inArray(annotations.type, query.types) : undefined,
        after ? olderThan(annotations.createdAt, annotations.id, new Date(after.at), after.id) : undefined,
      ),
    )
    .orderBy(desc(annotations.createdAt), desc(annotations.id))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  const notes = await toReadNotes(
    db,
    userId,
    page.map((r) => r.note),
  );
  const last = page[page.length - 1]?.note;
  return {
    notes: notes.map((note, i) => {
      const { book, chapterTitle, note: row } = page[i];
      return {
        ...note,
        book: book
          ? { id: book.id, slug: book.slug, title: book.title, author: book.author, coverUrl: book.coverUrl }
          : null,
        chapterTitle: chapterTitle ?? row.chapter,
        sourceTitle: row.sourceTitle,
      };
    }),
    nextCursor: rows.length > PAGE && last ? encodeCursor(last.createdAt.getTime(), last.id) : null,
  };
}
