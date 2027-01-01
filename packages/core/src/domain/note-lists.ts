// What a person sees of notes, by the gate: a chapter's leader and group notes in book order, the reader's layers for a book, and
// their own notes everywhere. Saving and changing notes is read-notes.ts.
import type * as W from "@foxing/types";
import { decodeCursor, encodeCursor, olderThan } from "@dustinedwards/site-runtime/d1";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { inList, type Db } from "../db";
import type * as catalogRepo from "../repositories/catalog";
import type { Annotation } from "../repositories/annotations";
import * as readerSocial from "../repositories/reader-social";
import * as socialRepo from "../repositories/social";
import { notBlocked, notHeld } from "../repositories/safety";
import { annotations, bookChapters, books, clubMembers } from "../schema";
import type { ClubMemberRole } from "../enums";
import { hrefKey } from "./chapter-position";
import { bookKind } from "./chapters";
import { domainErrors } from "./errors";
import { canModerate, isActiveMember } from "./membership";
import { readGate, type ReadGate } from "./read-gate";
import { toReadNotes } from "./read-notes";
import { locatorPlace, reachedChapterIds } from "./reader-chapters";

type Book = NonNullable<Awaited<ReturnType<typeof catalogRepo.getBookById>>>;

const PAGE = 50;
/** A book shows this many of the reader's friends' notes at most: the newest. */
const FRIENDS_NOTES = 500;
/** The reader draws a book's notes all at once, so they come many to a page. */
const BOOK_PAGE = 250;

/** The people leading a read: their shared notes are the chapter's guidance. */
async function leaderIds(db: Db, readId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: clubMembers.userId, role: clubMembers.role, status: clubMembers.status })
    .from(clubMembers)
    .where(eq(clubMembers.clubId, readId));
  return rows
    .filter((m) => isActiveMember(m.status) && canModerate(m.role as ClubMemberRole))
    .map((m) => m.userId);
}

/** Whether the gate shows this viewer a note shared with a read: the leaders' with the chapter's guidance, anyone's once its talk is open. */
export async function maySeeSharedNote(
  db: Db,
  viewerId: string,
  note: { owner: string; readId: string; chapterId?: string | null },
): Promise<boolean> {
  const gate = note.chapterId ? await readGate(db, viewerId, note.readId) : null;
  if (!gate || !note.chapterId) return false;
  const answers = gate.answers(note.chapterId);
  return (
    answers.group || (answers.guidance && (await leaderIds(db, note.readId)).includes(note.owner))
  );
}

/** Where a note sits in its chapter: by the chapter's pieces, then how far down the file. A note with no position comes last. */
function inBookOrder<Row extends Pick<Annotation, "locator" | "createdAt">>(
  rows: Row[],
  spans: { href: string }[] | null,
): Row[] {
  const fileAt = new Map((spans ?? []).map((s, i) => [hrefKey(s.href), i]));
  const place = (r: Row): [number, number] => {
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

/** Where each note shared with a read in a chapter sits, replies included, the viewer's blocks applied: enough to put them in order. */
function placesIn(db: Db, viewerId: string, readId: string, chapterId: string) {
  return db
    .select({
      id: annotations.id,
      userId: annotations.userId,
      parentId: annotations.parentId,
      isPinned: annotations.isPinned,
      locator: annotations.locator,
      createdAt: annotations.createdAt,
    })
    .from(annotations)
    .where(
      and(
        eq(annotations.clubId, readId),
        eq(annotations.chapterId, chapterId),
        isNull(annotations.removedAt),
        notHeld(annotations.heldAt, annotations.userId, viewerId),
        notBlocked(db, viewerId, annotations.userId),
      ),
    )
    .orderBy(asc(annotations.createdAt));
}

/** These notes in full, in the order given. */
async function notesInOrder(db: Db, viewerId: string, places: { id: string }[]) {
  const ids = places.map((p) => p.id);
  const rows = await db.select().from(annotations).where(inList(annotations.id, ids));
  const at = new Map(ids.map((id, i) => [id, i]));
  return toReadNotes(
    db,
    viewerId,
    rows.sort((a, b) => at.get(a.id)! - at.get(b.id)!),
  );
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
    placesIn(db, viewerId, gate.readId, chapterId),
    leaderIds(db, gate.readId),
    db
      .select({ spans: bookChapters.spans })
      .from(bookChapters)
      .where(eq(bookChapters.id, chapterId)),
  ]);
  // Pinned notes first, then book order; each note is followed by its answers, oldest first.
  type Place = (typeof rows)[number];
  const replies = new Map<string, Place[]>();
  for (const r of rows)
    if (r.parentId) replies.set(r.parentId, [...(replies.get(r.parentId) ?? []), r]);
  const ordered = (list: Place[]): Place[] =>
    [
      ...inBookOrder(
        list.filter((r) => r.isPinned),
        chapter?.spans ?? null,
      ),
      ...inBookOrder(
        list.filter((r) => !r.isPinned),
        chapter?.spans ?? null,
      ),
    ].flatMap((r) => [r, ...(replies.get(r.id) ?? []).filter(shown)]);
  // An answer under a leader's note is the group's talk unless a leader wrote it: it waits until that talk is open to the viewer.
  const shown = (reply: Place) =>
    answers.group || reply.userId === viewerId || leaders.includes(reply.userId);
  const top = rows.filter((r) => !r.parentId);
  const byLeader = ordered(top.filter((r) => leaders.includes(r.userId)));
  const leader = cursor ? [] : await notesInOrder(db, viewerId, byLeader);
  if (!answers.group) return { leader, group: null };
  const byGroup = ordered(top.filter((r) => !leaders.includes(r.userId)));
  const from = cursor ? Math.max(0, Number.parseInt(cursor, 10) || 0) : 0;
  const page = byGroup.slice(from, from + PAGE);
  return {
    leader,
    group: {
      notes: await notesInOrder(db, viewerId, page),
      nextCursor: from + PAGE < byGroup.length ? String(from + PAGE) : null,
    },
  };
}

/**
 * A read's own copy of its book: each chapter whose group notes the gate opens to this viewer, with every note shared there in
 * book order and its answers under it. `closed` counts the chapters still shut to them, so nothing ahead of a reader is shown.
 */
export async function keepsakeNotes(
  db: Db,
  viewerId: string,
  gate: ReadGate,
): Promise<{ chapters: W.ReadKeepsake["chapters"]; closed: number }> {
  const all = gate.bookId
    ? await db
        .select({ id: bookChapters.id, title: bookChapters.title, spans: bookChapters.spans })
        .from(bookChapters)
        .where(and(eq(bookChapters.bookId, gate.bookId), eq(bookChapters.isBody, true)))
        .orderBy(asc(bookChapters.position))
    : [];
  const open = all.filter((c) => gate.answers(c.id).group);
  const rows = await db
    .select()
    .from(annotations)
    .where(
      and(
        eq(annotations.clubId, gate.readId),
        inList(
          annotations.chapterId,
          open.map((c) => c.id),
        ),
        isNull(annotations.removedAt),
        // A note still waiting for a person's look is in nobody's keepsake.
        isNull(annotations.heldAt),
        notBlocked(db, viewerId, annotations.userId),
      ),
    )
    .orderBy(asc(annotations.createdAt));
  const wire = new Map((await toReadNotes(db, viewerId, rows)).map((n) => [n.id, n]));
  const chapters = open.map((c) => {
    const here = rows.filter((r) => r.chapterId === c.id);
    const notes = inBookOrder(
      here.filter((r) => !r.parentId),
      c.spans,
    ).flatMap((r) => [r, ...here.filter((reply) => reply.parentId === r.id)]);
    return {
      chapterId: c.id,
      title: c.title,
      notes: notes.flatMap((r) => wire.get(r.id) ?? []),
    };
  });
  return { chapters, closed: all.length - open.length };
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
 * What the viewer's close friends shared with their friends in this book, newest first. A friend's note shows only in a chapter the
 * viewer has got to, so it never tells what is ahead; a note before the first chapter shows to all of them.
 */
async function friendsNotes(db: Db, viewerId: string, bookId: string, chapterId?: string) {
  const [friends, reached] = await Promise.all([
    socialRepo.listCloseFriendOfIds(db, viewerId),
    reachedChapterIds(db, viewerId, bookId),
  ]);
  if (friends.length === 0) return [];
  const rows = await db
    .select()
    .from(annotations)
    .where(
      and(
        eq(annotations.bookId, bookId),
        eq(annotations.visibility, "friends"),
        isNull(annotations.clubId),
        isNull(annotations.removedAt),
        isNull(annotations.heldAt),
        inList(annotations.userId, friends),
        chapterId
          ? eq(annotations.chapterId, chapterId)
          : or(isNull(annotations.chapterId), inList(annotations.chapterId, reached)),
        notBlocked(db, viewerId, annotations.userId),
      ),
    )
    .orderBy(desc(annotations.createdAt))
    .limit(FRIENDS_NOTES);
  const open = new Set(reached);
  return toReadNotes(
    db,
    viewerId,
    rows.filter((r) => !r.chapterId || open.has(r.chapterId)),
  );
}

/**
 * The reader's layers for a book: their own notes; their close friends' notes; with `read`, the leaders' and the group's from the chapters the gate opens to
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
  const [mine, friends, popular] = await Promise.all([
    first && viewerId ? myBookNotes(db, viewerId, book.id, query.chapter) : [],
    first && viewerId ? friendsNotes(db, viewerId, book.id, query.chapter) : [],
    first && classic ? readerSocial.popularHighlights(db, book.id) : [],
  ]);
  const out: W.BookNotes = {
    mine,
    leader: [],
    group: [],
    friends,
    talk: null,
    popular,
    nextCursor: null,
  };
  if (!viewerId || !query.read) return out;
  const gate = await readGate(db, viewerId, query.read);
  if (!gate || gate.bookId !== book.id) throw domainErrors.notFound("Read not found.");
  const inScope = gate.chapters
    .map((c) => c.chapterId)
    .filter((id) => !query.chapter || id === query.chapter);
  const guided = inScope.filter((id) => gate.answers(id).guidance);
  if (guided.length === 0) return out;
  const open = new Set(inScope.filter((id) => gate.answers(id).group));
  if (first && guided.some((id) => gate.answers(id).write)) out.talk = [...open];
  const leaders = await leaderIds(db, gate.readId);
  // Nobody whose notes this viewer may see: with both lists empty the filter below would let every note through.
  if (leaders.length === 0 && open.size === 0) return out;
  const after = decodeCursor(query.cursor);
  const rows = await db
    .select()
    .from(annotations)
    .where(
      and(
        eq(annotations.clubId, gate.readId),
        inList(annotations.chapterId, guided),
        isNull(annotations.removedAt),
        isNull(annotations.heldAt),
        ne(annotations.userId, viewerId),
        // The leaders' notes come with the guidance; anyone else's only where the group's talk is open.
        or(inList(annotations.userId, leaders), inList(annotations.chapterId, [...open])),
        after
          ? olderThan(annotations.createdAt, annotations.id, new Date(after.at), after.id)
          : undefined,
        notBlocked(db, viewerId, annotations.userId),
      ),
    )
    .orderBy(desc(annotations.createdAt), desc(annotations.id))
    .limit(BOOK_PAGE + 1);
  const page = rows.slice(0, BOOK_PAGE);
  const notes = await toReadNotes(db, viewerId, page);
  out.leader = notes.filter((n) => n.author && leaders.includes(n.author.id));
  out.group = notes.filter((n) => !n.author || !leaders.includes(n.author.id));
  const last = page[page.length - 1];
  out.nextCursor = rows.length > BOOK_PAGE ? encodeCursor(last.createdAt.getTime(), last.id) : null;
  return out;
}

/** Every note of these kinds the reader has, for the web's pages, which search and filter them in the browser. */
export async function allMyNotes(db: Db, userId: string, types: W.NoteType[]) {
  const notes: W.MyNotesPage["notes"] = [];
  let cursor: string | undefined;
  do {
    const page = await myNotes(db, userId, { types, cursor, limit: 500 });
    notes.push(...page.notes);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return notes;
}

/** The reader's own notes across every book, newest first. */
export async function myNotes(
  db: Db,
  userId: string,
  query: {
    types?: W.NoteType[];
    bookId?: string;
    /** Every word is in the note, its passage, or the title it came from. */
    words?: string[];
    cursor?: string;
    limit?: number;
  },
): Promise<W.MyNotesPage> {
  // A page is 50 for the apps.
  const size = Math.min(query.limit ?? PAGE, 500);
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
        query.bookId ? eq(annotations.bookId, query.bookId) : undefined,
        ...(query.words ?? []).map(
          (word) =>
            sql`instr(lower(coalesce(${annotations.body}, '') || ' ' || coalesce(${annotations.selectedText}, '') || ' ' || coalesce(${annotations.sourceTitle}, '') || ' ' || coalesce(${books.title}, '')), ${word.toLowerCase()}) > 0`,
        ),
        after
          ? olderThan(annotations.createdAt, annotations.id, new Date(after.at), after.id)
          : undefined,
      ),
    )
    .orderBy(desc(annotations.createdAt), desc(annotations.id))
    .limit(size + 1);
  const page = rows.slice(0, size);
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
          ? {
              id: book.id,
              slug: book.slug,
              title: book.title,
              author: book.author,
              coverUrl: book.coverUrl,
            }
          : null,
        chapterTitle,
        sourceTitle: row.sourceTitle,
      };
    }),
    nextCursor: rows.length > size && last ? encodeCursor(last.createdAt.getTime(), last.id) : null,
  };
}
