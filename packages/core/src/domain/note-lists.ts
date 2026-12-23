// What a person sees of notes, by the gate: a chapter's leader and group notes in book order, the reader's layers for a book, and
// their own notes everywhere. Saving and changing notes is read-notes.ts.
import type * as W from "@foxing/types";
import { decodeCursor, encodeCursor, olderThan } from "@dustinedwards/site-runtime/d1";
import { and, asc, desc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { inList, type Db } from "../db";
import type * as catalogRepo from "../repositories/catalog";
import type { Annotation } from "../repositories/annotations";
import * as readerSocial from "../repositories/reader-social";
import { notBlocked, notHeld } from "../repositories/safety";
import { annotations, bookChapters, books, clubMembers } from "../schema";
import type { ClubMemberRole } from "../enums";
import { hrefKey } from "./chapter-position";
import { bookKind } from "./chapters";
import { domainErrors } from "./errors";
import { canModerate, holdsSeat } from "./membership";
import { readGate, type ReadGate } from "./read-gate";
import { toReadNotes } from "./read-notes";
import { locatorPlace, reachedChapterIds } from "./reader-chapters";

type Book = NonNullable<Awaited<ReturnType<typeof catalogRepo.getBookById>>>;

const PAGE = 50;
/** A chapter page shows this many of the group's notes at most in one go; book order needs them all in hand. */
const CHAPTER_NOTES_LIMIT = 500;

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

/** The notes shared with a read in some chapters, replies included, the viewer's blocks applied. */
function sharedIn(db: Db, viewerId: string | null, readId: string, chapterIds: string[]) {
  return db
    .select()
    .from(annotations)
    .where(
      and(
        eq(annotations.clubId, readId),
        inList(annotations.chapterId, chapterIds),
        isNull(annotations.removedAt),
        notHeld(annotations.heldAt, annotations.userId, viewerId),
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
  // Pinned notes first, then book order; each note is followed by its answers, oldest first.
  const replies = new Map<string, Annotation[]>();
  for (const r of rows)
    if (r.parentId) replies.set(r.parentId, [...(replies.get(r.parentId) ?? []), r]);
  const ordered = (list: Annotation[]): Annotation[] =>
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
  const shown = (reply: Annotation) =>
    answers.group || reply.userId === viewerId || leaders.includes(reply.userId);
  const top = rows.filter((r) => !r.parentId);
  const byLeader = ordered(top.filter((r) => leaders.includes(r.userId)));
  const leader = cursor ? [] : await toReadNotes(db, viewerId, byLeader);
  if (!answers.group) return { leader, group: null };
  const byGroup = ordered(top.filter((r) => !leaders.includes(r.userId)));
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

/** A read's own copy holds this many notes at most. */
const KEEPSAKE_LIMIT = 1000;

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
    .orderBy(asc(annotations.createdAt))
    .limit(KEEPSAKE_LIMIT);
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
    readerSocial.closeFriendAuthorIds(db, viewerId),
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
    .limit(CHAPTER_NOTES_LIMIT);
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
        or(
          leaders.length > 0 ? inArray(annotations.userId, leaders) : undefined,
          open.size > 0 ? inList(annotations.chapterId, [...open]) : undefined,
        ),
        after
          ? olderThan(annotations.createdAt, annotations.id, new Date(after.at), after.id)
          : undefined,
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
  query: { types?: W.NoteType[]; cursor?: string; limit?: number },
): Promise<W.MyNotesPage> {
  // A page is 50 for the apps; the web's own lists search and filter in the browser, so they ask for more at once.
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
