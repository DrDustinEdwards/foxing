// The gate: the one place that decides what a person may see of a chapter and whether they may open a book's text. Every reader of
// chapter text, guidance, group talk and book files asks here; nothing else in the code decides it.
//
// | viewer                          | text of a release | intro, leader notes | group notes, thread | write (shared notes, posts) |
// | leader, co-leader               | yes               | yes                 | yes                 | yes                         |
// | seat, chapter not open          | no                | no                  | no                  | no                          |
// | seat, open, not finished        | yes               | yes                 | only if revealed    | yes                         |
// | seat, open, finished            | yes               | yes                 | yes                 | yes                         |
// | no seat                         | no                | no                  | no                  | no                          |
//
// A classic's text is public, so `text` is always yes for it. A shared note written before the chapter is finished is accepted and
// shown to others under this same table; a post needs `group` as well as `write`, since a thread the reader cannot see cannot be
// answered. A private note is allowed wherever `text` is yes. A canceled read keeps what had opened, to read only.
//
// A book's forum (clubs.is_forum) is every signed-in reader's with no seat: its general threads are open, and a chapter's thread opens
// once the reader has got that far in the book (any chapter at or after it reached, or the book finished on their shelf). It has no
// leaders, no schedule, no notes and no text of its own.
//
// A read of someone else's release (its writer lets clubs pick it) has notes and talk but opens none of the text, to its leader neither:
// each reader opens what the writer's page gives them (writer-page.ts), free or as a member.
//
// A chapter outside the read's schedule (a part page, front matter) follows the next scheduled chapter in the book, and one after the
// last scheduled chapter follows that last one: it opens when the chapter it follows opens, and counts as finished or revealed with it.
import type { GateAnswers } from "@foxing/types";
import { and, eq, isNotNull, or } from "drizzle-orm";
import { inList, type Db } from "../db";
import { ownsBook } from "../repositories/bought";
import type { Book } from "../repositories/catalog/books";
import {
  bookChapters,
  books,
  clubMembers,
  clubs,
  readChapters,
  readerChapters,
  userBooks,
} from "../schema";
import { bookKind, listChapters } from "./chapters";
import { canModerate, isActiveMember } from "./membership";
import type { ClubMemberRole } from "../enums";
import { pageAccess, type PageBook } from "./writer-page";

const NOTHING: GateAnswers = { text: false, guidance: false, group: false, write: false };
const EVERYTHING: GateAnswers = { text: true, guidance: true, group: true, write: true };

/** The table above, for one viewer and one chapter. */
export function gateAnswers(v: {
  classic: boolean;
  leads: boolean;
  seat: boolean;
  open: boolean;
  finished: boolean;
  revealed: boolean;
  /** The read was canceled, or a leader muted this reader: nothing more is written. */
  closed?: boolean;
}): GateAnswers {
  if (v.leads) return v.closed ? { ...EVERYTHING, write: false } : EVERYTHING;
  if (!v.seat || !v.open) return { ...NOTHING, text: v.classic };
  return { text: true, guidance: true, group: v.finished || v.revealed, write: !v.closed };
}

type BookFacts = Pick<Book, "sourceType" | "withdrawnBy"> & PageBook;
type ReadRow = Pick<
  typeof clubs.$inferSelect,
  "id" | "currentBookId" | "publishedAt" | "cancelledAt" | "selfPaced"
>;
type SeatRow = { status: string; role: string } | null | undefined;

export type ReadChapterRow = Pick<
  typeof readChapters.$inferSelect,
  "chapterId" | "position" | "opensAt" | "intro" | "threadId"
> & { status: string };

export interface ReadGate {
  readId: string;
  bookId: string | null;
  /** Leader or co-leader. */
  leads: boolean;
  /** An active or past-due seat in a published read, the people leading it included. */
  seat: boolean;
  /** The read's general talk, which belongs to no chapter: a seat reads its threads, polls and meetings. Any signed-in reader in a forum. */
  talk: boolean;
  /** And writes there (a post, a vote, an RSVP) unless the read is canceled or a leader muted them. */
  post: boolean;
  /** The read's chapters in order, opening times and intros included: show one only as `answers` allows. */
  chapters: ReadChapterRow[];
  isOpen(chapterId: string): boolean;
  answers(chapterId: string): GateAnswers;
}

/** A chapter finished on any trip through the book counts; "Show me anyway" is kept apart and never counts as finished. */
async function readerMarks(db: Db, viewerId: string, bookIds: string[]) {
  const rows = await db
    .select({
      chapterId: readerChapters.chapterId,
      finishedAt: readerChapters.finishedAt,
      revealedAt: readerChapters.revealedAt,
    })
    .from(readerChapters)
    .where(
      and(
        eq(readerChapters.userId, viewerId),
        inList(readerChapters.bookId, bookIds),
        or(isNotNull(readerChapters.finishedAt), isNotNull(readerChapters.revealedAt)),
      ),
    );
  return {
    finished: new Set(rows.filter((r) => r.finishedAt).map((r) => r.chapterId)),
    revealed: new Set(rows.filter((r) => r.revealedAt).map((r) => r.chapterId)),
  };
}

function seatIn(read: ReadRow, member: SeatRow) {
  const leads =
    !!member && isActiveMember(member.status) && canModerate(member.role as ClubMemberRole);
  // A draft is its leaders' alone until it is published.
  const seat = leads || (!!member && isActiveMember(member.status) && !!read.publishedAt);
  return { leads, seat };
}

/** Which of these people may still hear a read's talk: anyone on a book's own talk page, and in a group whoever has a seat now. */
export async function stillIn(db: Db, readId: string, userIds: string[]): Promise<Set<string>> {
  const [read] = await db.select().from(clubs).where(eq(clubs.id, readId));
  if (!read) return new Set();
  if (read.isForum) return new Set(userIds);
  const members = await db
    .select()
    .from(clubMembers)
    .where(and(eq(clubMembers.clubId, readId), inList(clubMembers.userId, userIds)));
  return new Set(members.filter((m) => seatIn(read, m).seat).map((m) => m.userId));
}

/** A ready chapter's time has come by `until`. A self-paced read has no times. */
export const hasOpened = (selfPaced: boolean, opensAt: Date | null, until: Date): boolean =>
  selfPaced || (!!opensAt && opensAt <= until);

/**
 * Open: the chapter's text is ready and its time has come; a self-paced read opens every ready chapter at once, and nothing opens in a
 * draft. An open chapter never closes: a canceled read keeps the chapters that had opened by then.
 */
export function chapterIsOpen(
  read: ReadRow,
  chapter: { opensAt: Date | null; status: string },
  now: Date,
): boolean {
  if (!read.publishedAt || chapter.status !== "ready") return false;
  const until = read.cancelledAt && read.cancelledAt < now ? read.cancelledAt : now;
  return hasOpened(read.selfPaced, chapter.opensAt, until);
}

/** For each chapter of a book in order, the scheduled chapter it follows: itself when scheduled. See the top of the file. */
function followedChapters(
  order: readonly string[],
  scheduled: ReadonlySet<string>,
): (chapterId: string) => string {
  const follows = new Map<string, string>();
  let next = order.filter((id) => scheduled.has(id)).at(-1);
  for (const id of [...order].reverse()) {
    if (scheduled.has(id)) next = id;
    else if (next) follows.set(id, next);
  }
  return (chapterId) => follows.get(chapterId) ?? chapterId;
}

/** The chapters of these books, each book's in order. */
const bookOrder = (db: Db, bookIds: string[]) =>
  db
    .select({ id: bookChapters.id, bookId: bookChapters.bookId })
    .from(bookChapters)
    .where(inList(bookChapters.bookId, bookIds))
    .orderBy(bookChapters.position);

const readChapterRows = (db: Db, readIds: string[]) =>
  db
    .select({
      readId: readChapters.clubId,
      chapterId: readChapters.chapterId,
      position: readChapters.position,
      opensAt: readChapters.opensAt,
      intro: readChapters.intro,
      threadId: readChapters.threadId,
      status: bookChapters.status,
    })
    .from(readChapters)
    .innerJoin(bookChapters, eq(bookChapters.id, readChapters.chapterId))
    .where(inList(readChapters.clubId, readIds))
    .orderBy(readChapters.position);

/** A forum's gate: see the top of the file. An admin can mute a reader there. */
async function forumGate(
  db: Db,
  viewerId: string | null,
  forum: { id: string; currentBookId: string | null },
  ids: string[],
  muted: boolean,
): Promise<ReadGate> {
  const bookId = forum.currentBookId;
  const [reached, [shelf]] = await Promise.all([
    viewerId && bookId
      ? db
          .selectDistinct({ chapterId: readerChapters.chapterId })
          .from(readerChapters)
          .where(and(eq(readerChapters.userId, viewerId), eq(readerChapters.bookId, bookId)))
      : [],
    viewerId && bookId
      ? db
          .select({ status: userBooks.status })
          .from(userBooks)
          .where(and(eq(userBooks.userId, viewerId), eq(userBooks.bookId, bookId)))
      : [],
  ]);
  const got = new Set<string>(reached.map((r: { chapterId: string }) => r.chapterId));
  const far =
    shelf?.status === "finished"
      ? ids.length
      : Math.max(-1, ...ids.map((id, i) => (got.has(id) ? i : -1)));
  const isOpen = (chapterId: string) => {
    const at = ids.indexOf(chapterId);
    return !!viewerId && at >= 0 && at <= far;
  };
  return {
    readId: forum.id,
    bookId,
    leads: false,
    seat: false,
    talk: !!viewerId,
    post: !!viewerId && !muted,
    chapters: [],
    isOpen,
    answers: (chapterId) => ({
      text: false,
      guidance: false,
      group: isOpen(chapterId),
      write: isOpen(chapterId) && !muted,
    }),
  };
}

/** The gate for one viewer in one read; null when there is no such read. A viewer with no seat gets answers too, all of them no. */
export const readGate = async (db: Db, viewerId: string | null, readId: string, now?: Date) =>
  (await readGates(db, viewerId, [readId], now)).get(readId) ?? null;

/** The same for several reads at once, by read id: a read that is not there has no gate. */
export async function readGates(
  db: Db,
  viewerId: string | null,
  readIds: string[],
  now: Date = new Date(),
): Promise<Map<string, ReadGate>> {
  if (readIds.length === 0) return new Map();
  // A writer's page has members and chapters but no group: no talk, notes or polls of its own.
  const reads = (await db.select().from(clubs).where(inList(clubs.id, readIds))).filter(
    (r) => !r.isWriter,
  );
  const bookIds = reads.flatMap((r) => r.currentBookId ?? []);
  const [members, bookRows, chapters, marks, order] = await Promise.all([
    viewerId
      ? db
          .select()
          .from(clubMembers)
          .where(and(inList(clubMembers.clubId, readIds), eq(clubMembers.userId, viewerId)))
      : [],
    bookIds.length > 0 ? db.select().from(books).where(inList(books.id, bookIds)) : [],
    readChapterRows(db, readIds),
    viewerId && bookIds.length > 0
      ? readerMarks(db, viewerId, bookIds)
      : { finished: new Set<string>(), revealed: new Set<string>() },
    bookIds.length > 0 ? bookOrder(db, bookIds) : [],
  ]);
  const gates = await Promise.all(
    reads.map((read) => {
      const member = members.find((m) => m.clubId === read.id);
      const muted = !!member?.mutedUntil && member.mutedUntil > now;
      const ids = order.filter((c) => c.bookId === read.currentBookId).map((c) => c.id);
      if (read.isForum) return forumGate(db, viewerId, read, ids, muted);
      return groupGate(db, viewerId, now, {
        read,
        member,
        muted,
        book: bookRows.find((b) => b.id === read.currentBookId),
        chapters: chapters.filter((c) => c.readId === read.id),
        order: ids,
        marks,
      });
    }),
  );
  return new Map(gates.map((g) => [g.readId, g]));
}

/** One read's gate from its rows. */
async function groupGate(
  db: Db,
  viewerId: string | null,
  now: Date,
  {
    read,
    member,
    muted,
    book,
    chapters,
    order,
    marks,
  }: {
    read: typeof clubs.$inferSelect;
    member: SeatRow;
    muted: boolean;
    book: Book | undefined;
    chapters: ReadChapterRow[];
    order: string[];
    marks: Awaited<ReturnType<typeof readerMarks>>;
  },
): Promise<ReadGate> {
  const { leads, seat } = seatIn(read, member);
  const classic = !!book && bookKind(book) === "classic";
  const elsewhere =
    book && bookKind(book) === "release" && book.addedBy !== read.creatorId
      ? { access: await bookAccess(db, viewerId, book, now) }
      : null;
  // An admin's withdrawal closes the text to everyone, the people leading the read included.
  const withdrawn = book?.withdrawnBy === "admin";
  const openIds = new Set(
    chapters.filter((c) => chapterIsOpen(read, c, now)).map((c) => c.chapterId),
  );
  const followed = followedChapters(order, new Set(chapters.map((c) => c.chapterId)));
  const closed = (!!read.cancelledAt && read.cancelledAt <= now) || muted;
  return {
    readId: read.id,
    bookId: read.currentBookId,
    leads,
    seat,
    talk: seat,
    post: seat && !closed,
    chapters,
    isOpen: (chapterId) => openIds.has(followed(chapterId)),
    answers(chapterId) {
      const ids = [chapterId, followed(chapterId)];
      const a = gateAnswers({
        classic,
        leads,
        seat,
        open: openIds.has(ids[1]),
        finished: ids.some((id) => marks.finished.has(id)),
        revealed: ids.some((id) => marks.revealed.has(id)),
        closed,
      });
      if (elsewhere) return { ...a, text: mayOpenChapter(elsewhere.access, chapterId) };
      return withdrawn ? { ...a, text: false } : a;
    },
  };
}

/** The chapters of a book whose text a viewer may open: every one, or these ids. */
export type BookAccess = "all" | ReadonlySet<string>;

/**
 * Whether, and how far, this viewer may open a book's text, in any read or none. A classic is anyone's. An upload is only ever its
 * owner's. A release is its writer's; a seat's, in a read its writer leads, as far as that read's chapters have opened; and anyone's
 * as far as the writer's page opens it to them; and whoever bought the finished book has all of it. An admin's withdrawal closes it to
 * everyone, a writer's leaves it to its buyers and the seats that hold it. A listing has no text. Null means the book is not theirs to open.
 */
export async function bookAccess(
  db: Db,
  viewerId: string | null,
  book: BookFacts,
  now: Date = new Date(),
): Promise<BookAccess | null> {
  const kind = bookKind(book);
  if (kind === "classic") return "all";
  if (kind === "listing") return null;
  if (kind === "upload") return !!viewerId && book.addedBy === viewerId ? "all" : null;
  if (book.withdrawnBy === "admin") return null;
  if (viewerId && book.addedBy === viewerId) return "all";
  // A buyer has the finished book: every ready chapter, never one still being written.
  if (viewerId && (await ownsBook(db, book.id, viewerId)))
    return new Set(
      (await listChapters(db, book.id)).filter((c) => c.status === "ready").map((c) => c.id),
    );

  const open = await pageAccess(db, viewerId, book, now);
  const onPage = open.size > 0 ? open : null;
  if (!viewerId || !book.addedBy) return onPage;

  const seats = await db
    .select({ read: clubs, status: clubMembers.status, role: clubMembers.role })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(
      and(
        eq(clubMembers.userId, viewerId),
        eq(clubs.currentBookId, book.id),
        eq(clubs.creatorId, book.addedBy),
      ),
    );
  const held = seats.map((s) => ({ read: s.read, ...seatIn(s.read, s) })).filter((s) => s.seat);
  if (held.length === 0) return onPage;
  if (held.some((s) => s.leads)) return "all";

  const readIds = held.map((s) => s.read.id);
  const [order, chapters] = await Promise.all([
    bookOrder(db, [book.id]).then((rows) => rows.map((c) => c.id)),
    readChapterRows(db, readIds),
  ]);
  for (const s of held) {
    const rows = chapters.filter((c) => c.readId === s.read.id);
    const opened = new Set(
      rows.filter((c) => chapterIsOpen(s.read, c, now)).map((c) => c.chapterId),
    );
    const followed = followedChapters(order, new Set(rows.map((c) => c.chapterId)));
    for (const id of order) if (opened.has(followed(id))) open.add(id);
  }
  return open;
}

/**
 * Whether a viewer may see a book's chapter list and keep a reading record in it: anyone for a listing, which has no text here, and
 * otherwise whoever may open any of the book. Nobody keeps a place in a book they cannot see.
 */
export async function maySeeBook(
  db: Db,
  viewerId: string | null,
  book: BookFacts,
  now: Date = new Date(),
): Promise<boolean> {
  return bookKind(book) === "listing" || !!(await bookAccess(db, viewerId, book, now));
}

export const mayOpenChapter = (access: BookAccess | null, chapterId: string): boolean =>
  access === "all" || !!access?.has(chapterId);

/** The files that list a book's chapters. To a viewer holding only some chapters they are sent cut down to those, never as stored. */
export const BOOK_INDEX_FILES: ReadonlySet<string> = new Set([
  "manifest.json",
  "position-list.json",
]);

/** Only a classic's slug takes the public, cached file path: `u_`, `r_` and any other slug with a prefix go through the gate. */
export const isPrivateSlug = (slug: string): boolean => slug.includes("_");

/**
 * The stored files of a book this viewer may be sent, by the book's slug: all of them, none (null), or a test of a file's path under
 * the slug. A chapter's file goes to those who may open that chapter; pictures, styles and fonts go to anyone who may open any of
 * the book.
 */
async function openBookFiles(
  db: Db,
  viewerId: string | null,
  slug: string,
  now: Date,
): Promise<"all" | ((path: string) => boolean) | null> {
  const [book] = await db.select().from(books).where(eq(books.slug, slug)).limit(1);
  const access = book ? await bookAccess(db, viewerId, book, now) : null;
  if (!access || access === "all") return access;
  if (access.size === 0) return null;
  // A chapter can cover several files and a file several chapters: the file goes to whoever may open any chapter with a piece in it.
  const listed = new Set<string>();
  const open = new Set<string>();
  for (const c of await listChapters(db, book.id)) {
    for (const href of [c.href, ...(c.spans ?? []).map((s) => s.href)]) {
      if (!href) continue;
      listed.add(href);
      if (access.has(c.id)) open.add(href);
    }
  }
  // No chapter's file: a picture, style or font comes with any open chapter; a page of text that no chapter lists goes to nobody.
  return (path) => (listed.has(path) ? open.has(path) : !/\.x?html?$/i.test(path));
}

/**
 * Whether this viewer may be sent one stored file of a book, by the book's slug and the file's path under it. The index files are
 * refused to a viewer who holds only some chapters: the caller sends those cut down with `bookIndexCut`.
 */
export async function canOpenBookFile(
  db: Db,
  viewerId: string | null,
  slug: string,
  path: string,
  now: Date = new Date(),
): Promise<boolean> {
  const files = await openBookFiles(db, viewerId, slug, now);
  return files === "all" || (!!files && !BOOK_INDEX_FILES.has(path) && files(path));
}

/**
 * A manifest or position list without the chapters still closed: every entry whose `href` is a file the viewer may not be sent is
 * taken out, wherever it sits, so the answer never lists what it holds back.
 */
export function withoutClosedChapters(value: unknown, mayOpen: (path: string) => boolean): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value
      .filter((v) => typeof v?.href !== "string" || mayOpen(v.href.split(/[#?]/)[0]))
      .map((v) => withoutClosedChapters(v, mayOpen));
  }
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, withoutClosedChapters(v, mayOpen)]),
  );
}

/**
 * How to cut a book's index file down for a viewer who holds only some of its chapters; null when they hold none of the book. A
 * viewer who holds all of it is sent the file as stored (`canOpenBookFile`).
 */
export async function bookIndexCut(
  db: Db,
  viewerId: string | null,
  slug: string,
  now: Date = new Date(),
): Promise<((index: unknown) => unknown) | null> {
  const files = await openBookFiles(db, viewerId, slug, now);
  if (!files) return null;
  return (index) => (files === "all" ? index : withoutClosedChapters(index, files));
}
