// Reads in their /api/v1 wire shape. Without a seat a read shows its title, about, cover, book, leader, chapter titles and dates,
// price and seats taken, and nothing else: no intros, talk, polls, meetings or people. A link-only read is "not found" without its
// code. What the gate holds back is left out of the answer.
import type * as W from "@foxing/types";
import { decodeCursor, encodeCursor } from "@dustinedwards/site-runtime/d1";
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { type AffiliateConfig, buyLinks } from "../config/affiliate";
import { type Db, inList, likeContains, olderThan } from "../db";
import type { SeatBilling } from "../domain/club-guards";
import { bookKind } from "../domain/chapters";
import { isBookClub, isClubMember } from "../domain/book-clubs";
import { canModerate, isActiveMember } from "../domain/membership";
import { type ReadGate, readGate } from "../domain/read-gate";
import { dayOf } from "../domain/read-schedule";
import { readThreads } from "../domain/read-talk";
import { talkCounts } from "./read-progress";
import { FINISHES_AFTER_MS, isJoinable, publishNeeds, readState } from "../domain/reads";
import { booksLike, booksOfGenre } from "../repositories/club-finder";
import * as clubsRepo from "../repositories/clubs";
import { getProfileSummaries } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import * as safetyRepo from "../repositories/safety";
import { books, clubs } from "../schema";
import { readMeetings, readPolls } from "./clubs";
import { forYou } from "./finding";
import { mySeat } from "./seats";
import { ms } from "./wire";

type Read = clubsRepo.Club;
type Seat = clubsRepo.ClubMember;
type Book = typeof books.$inferSelect;

const PAGE = 50;
/** A chapter counts toward the streak when it was finished within this long of opening. */
const STREAK_WINDOW_MS = 48 * 60 * 60 * 1000;

/** An upload is never a read's book, so a read's book has one of the other three kinds. */
const readBookKind = (book: Pick<Book, "sourceType">): W.ReadBookKind => {
  const kind = bookKind(book);
  return kind === "upload" ? "listing" : kind;
};

export async function booksOf(
  db: Db,
  reads: Pick<Read, "currentBookId">[],
): Promise<Map<string, Book>> {
  const ids = reads.flatMap((r) => r.currentBookId ?? []);
  if (ids.length === 0) return new Map();
  const rows = await db.select().from(books).where(inList(books.id, ids));
  return new Map(rows.map((b) => [b.id, b]));
}

/** The book clubs a set of reads belong to. */
async function readClubs(
  db: Db,
  reads: Pick<Read, "clubId">[],
): Promise<Map<string, W.BookClubRef>> {
  const ids = reads.flatMap((r) => r.clubId ?? []);
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: clubs.id, slug: clubs.slug, name: clubs.name })
    .from(clubs)
    .where(and(inList(clubs.id, ids), isNull(clubs.deletedAt)));
  return new Map(rows.map((c) => [c.id, c]));
}

/** Reads as cards: all a list, or a person without a seat, sees of one. */
export async function readCards(
  db: Db,
  reads: Read[],
  nowMs = Date.now(),
  /** Their books, when the caller has them. */
  known?: Map<string, Book>,
): Promise<W.ReadCard[]> {
  const ids = reads.map((r) => r.id);
  const [seats, spans, bookRows, leaders, ownClubs] = await Promise.all([
    clubsRepo.countActiveMembersFor(db, ids),
    readsRepo.chapterSpans(db, ids),
    known ?? booksOf(db, reads),
    getProfileSummaries(
      db,
      reads.map((r) => r.creatorId),
    ),
    readClubs(db, reads),
  ]);
  return reads.map((r) => {
    const book = r.currentBookId ? bookRows.get(r.currentBookId) : undefined;
    const span = spans.get(r.id);
    const state = readState(r, span, nowMs);
    const seatsTaken = seats.get(r.id) ?? 0;
    const priced = r.priceCents && r.currency && r.priceKind;
    return {
      id: r.id,
      slug: r.slug,
      title: r.name,
      about: r.description,
      coverUrl: r.coverUrl,
      visibility: r.visibility as W.ReadCard["visibility"],
      isVerified: r.isVerified,
      state,
      leader: leaders.get(r.creatorId) ?? null,
      book: book
        ? {
            id: book.id,
            slug: book.slug,
            title: book.title,
            author: book.author,
            coverUrl: book.coverUrl,
          }
        : null,
      bookKind: book ? readBookKind(book) : null,
      selfPaced: r.selfPaced,
      adultsOnly: r.adultsOnly,
      startsOn: r.startsOn,
      opensOn: span?.first ? dayOf(span.first, r.timezone) : r.startsOn,
      price: priced
        ? {
            cents: r.priceCents as number,
            currency: r.currency as string,
            kind: r.priceKind as W.ReadPrice["kind"],
          }
        : null,
      seatsTaken,
      canJoin: isJoinable(r, state) && (r.maxMembers == null || seatsTaken < r.maxMembers),
      full: isJoinable(r, state) && r.maxMembers != null && seatsTaken >= r.maxMembers,
      club: (r.clubId && ownClubs.get(r.clubId)) || null,
    };
  });
}

const buysOf = (book: Book | undefined, affiliate?: AffiliateConfig): W.BuyLink[] =>
  book && readBookKind(book) === "listing" ? buyLinks(book, affiliate) : [];

export async function readInfo(db: Db, read: Read, affiliate?: AffiliateConfig) {
  const books = await booksOf(db, [read]);
  const [card] = await readCards(db, [read], Date.now(), books);
  const info: W.ReadInfo = {
    ...card,
    memberApproval: read.memberApproval,
    joinQuestions: read.joinQuestions ?? [],
    rules: read.rules,
    welcome: read.welcome,
    seatLimit: read.maxMembers,
    timezone: read.timezone,
    openTime: read.openTime,
    pace: read.pace ?? null,
    buys: buysOf(books.get(read.currentBookId ?? ""), affiliate),
    createdAt: read.createdAt.getTime(),
    publishedAt: ms(read.publishedAt),
    finishedAt: ms(read.finishedAt),
    cancelledAt: ms(read.cancelledAt),
  };
  return info;
}

/** `readState` (domain/reads.ts) of a published read, in SQL. */
function inState(state: NonNullable<W.ReadsQuery["state"]>, nowMs: number): SQL {
  const dates = sql`FROM read_chapters WHERE club_id = ${clubs.id}`;
  const over = sql`(${clubs.finishedAt} IS NOT NULL OR (${clubs.selfPaced} = 0
    AND NOT EXISTS (SELECT 1 ${dates} AND opens_at IS NULL)
    AND coalesce((SELECT max(opens_at) ${dates}), ${nowMs}) <= ${nowMs - FINISHES_AFTER_MS}))`;
  const begun = sql`(${clubs.selfPaced} = 1 OR EXISTS (SELECT 1 ${dates} AND opens_at <= ${nowMs}))`;
  if (state === "finished") return over;
  return state === "running" ? sql`NOT ${over} AND ${begun}` : sql`NOT ${over} AND NOT ${begun}`;
}

/** What a read must be to be listed for anyone. A book club and what it reads are found under book clubs, never here. */
const listed = and(
  eq(clubs.visibility, "public"),
  isNotNull(clubs.publishedAt),
  isNull(clubs.cancelledAt),
  isNotNull(clubs.currentBookId),
  isNull(clubs.clubId),
);

/** Listed reads whose first chapter has yet to open, the soonest first. */
export async function startingReads(db: Db, limit: number): Promise<W.ReadCard[]> {
  const first = sql`(SELECT min(opens_at) FROM read_chapters WHERE club_id = ${clubs.id})`;
  const rows = await db
    .select()
    .from(clubs)
    .where(and(listed, inState("open", Date.now()), isNotNull(first)))
    .orderBy(first, clubs.id)
    .limit(limit);
  return readCards(db, rows);
}

/** GET /reads: listed reads only, newest first. With `notOf`, the reads that person has a seat in are left out before the page is cut. */
export async function listedReads(
  db: Db,
  query: W.ReadsQuery,
  notOf?: string,
): Promise<W.ReadsPage> {
  const after = decodeCursor(query.cursor);
  const rows = await db
    .select()
    .from(clubs)
    .where(
      and(
        listed,
        query.q
          ? or(
              likeContains(clubs.name, query.q),
              inArray(clubs.currentBookId, booksLike(db, query.q)),
            )
          : undefined,
        query.state && inState(query.state, Date.now()),
        query.genre ? inArray(clubs.currentBookId, booksOfGenre(query.genre)) : undefined,
        query.bookId ? eq(clubs.currentBookId, query.bookId) : undefined,
        query.freeOnly ? isNull(clubs.priceCents) : undefined,
        notOf ? notInArray(clubs.id, readsRepo.seatedIn(db, notOf)) : undefined,
        after ? olderThan(clubs.createdAt, clubs.id, new Date(after.at), after.id) : undefined,
      ),
    )
    .orderBy(desc(clubs.createdAt), desc(clubs.id))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  const last = rows.length > PAGE ? page[page.length - 1] : undefined;
  return {
    reads: await readCards(db, page),
    nextCursor: last ? encodeCursor(last.createdAt.getTime(), last.id) : null,
  };
}

/** GET /reads/for-you: reads of a book on the reader's shelf, and reads the people they follow are in. */
export function readsForYou(db: Db, userId: string): Promise<W.ForYou<W.ReadCard>> {
  return forYou(
    db,
    userId,
    "read",
    (rows) => readCards(db, rows),
    (read, bookIds) => !!read.book && bookIds.has(read.book.id),
  );
}

const rowOf = <R>(r: { read: R }) => r.read;

/** Each card with the person's own seat in it; `rows` and `cards` are in the same order. */
export const withSeats = <C>(rows: { seat: { role: string; status: string } }[], cards: C[]) =>
  cards.map((card, i) => ({
    ...card,
    seat: { role: rows[i].seat.role as W.SeatRole, status: rows[i].seat.status as W.SeatStatus },
  }));

/**
 * GET /reads/mine: every read the person has a seat in or is waiting on, a book club's reads among them and never the club itself.
 * An invitation shows once its read is published.
 */
export async function myReads(db: Db, userId: string): Promise<W.MyReadCard[]> {
  const rows = (await readsRepo.listSeatsForUser(db, userId)).filter(
    (r) =>
      (r.read.publishedAt || r.read.creatorId === userId) &&
      !isBookClub(r.read) &&
      !r.read.isWriter,
  );
  return withSeats(rows, await readCards(db, rows.map(rowOf)));
}

/** Chapters in a row finished within 48 hours of opening, counted back from the newest open one, which may still be running. */
function streakOf(chapters: W.ReadChapterItem[], nowMs: number): number {
  const open = chapters.filter((c) => c.isOpen && c.opensAt !== null);
  let streak = 0;
  for (let i = open.length - 1; i >= 0; i--) {
    const opened = open[i].opensAt as number;
    const finished = open[i].finishedAt;
    if (finished !== null && finished - opened <= STREAK_WINDOW_MS) streak++;
    else if (i !== open.length - 1 || finished !== null || nowMs - opened > STREAK_WINDOW_MS) break;
  }
  return streak;
}

/** The read's chapters as one seat sees them, each with the gate's four answers. */
export async function readChapterItems(
  db: Db,
  read: Read,
  seat: Seat,
  gate: ReadGate,
): Promise<W.ReadPageChapter[]> {
  const [chapters, finished, talk, records] = await Promise.all([
    readsRepo.listReadChapters(db, read.id),
    readsRepo.finishedCounts(db, read.id),
    talkCounts(db, read.id),
    read.currentBookId
      ? readsRepo.chapterRecords(db, seat.userId, read.currentBookId)
      : new Map<string, readsRepo.ChapterRecord>(),
  ]);
  return chapters.map((c) => {
    const record = records.get(c.chapterId);
    const answers = gate.answers(c.chapterId);
    return {
      chapterId: c.chapterId,
      title: c.title,
      opensAt: ms(c.opensAt),
      reachedAt: ms(record?.reachedAt),
      finishedAt: ms(record?.finishedAt),
      revealedAt: ms(record?.revealedAt),
      isOpen: gate.isOpen(c.chapterId),
      gate: answers,
      finishedCount: finished.get(c.chapterId) ?? 0,
      waiting: answers.group ? 0 : (talk.get(c.chapterId) ?? 0),
    };
  });
}

/** GET /reads/:id/reports: the leaders' queue, without who reported. */
export async function readReports(
  db: Db,
  readId: string,
  cursor?: string,
): Promise<W.ReadReportsPage> {
  const { rows, more } = await safetyRepo.listReadReports(
    db,
    readId,
    decodeCursor(cursor) ?? undefined,
  );
  const people = await getProfileSummaries(
    db,
    rows.flatMap((r) => r.reportedUserId ?? []),
  );
  const last = rows.at(-1);
  return {
    reports: rows.map(({ reportedUserId, createdAt, held, ...r }) => ({
      ...r,
      ...(held ? { held: true } : {}),
      targetType: r.targetType as W.ReportTarget,
      reason: r.reason as W.ReportReason,
      reported: people.get(reportedUserId ?? "") ?? null,
      createdAt: createdAt.getTime(),
    })),
    nextCursor: more && last ? encodeCursor(last.createdAt.getTime(), last.id) : null,
  };
}

/** Each chapter's intro, for the leaders' edit to answer with. */
export async function readIntros(db: Db, readId: string): Promise<Map<string, string | null>> {
  return new Map((await readsRepo.listReadChapters(db, readId)).map((c) => [c.chapterId, c.intro]));
}

/** GET /join/:code, and what the read's page says to a person without a seat. */
export async function joinPreview(
  db: Db,
  read: Read,
  affiliate?: AffiliateConfig,
): Promise<W.JoinPreview> {
  const books = await booksOf(db, [read]);
  const [[card], chapters] = await Promise.all([
    readCards(db, [read], Date.now(), books),
    readsRepo.listReadChapters(db, read.id),
  ]);
  return {
    isClub: isBookClub(read),
    read: card,
    chapters: chapters.map((c) => ({
      chapterId: c.chapterId,
      title: c.title,
      opensAt: ms(c.opensAt),
    })),
    memberApproval: read.memberApproval,
    buys: buysOf(books.get(read.currentBookId ?? ""), affiliate),
  };
}

async function leading(db: Db, read: Read, billing: SeatBilling): Promise<W.ReadLeading> {
  const [statuses, openReports, chapters, finished, needs] = await Promise.all([
    readsRepo.countByStatus(db, read.id),
    readsRepo.countOpenReports(db, read.id),
    readsRepo.listReadChapters(db, read.id),
    readsRepo.finishedCounts(db, read.id),
    read.publishedAt ? [] : publishNeeds(db, read, billing),
  ]);
  return {
    // Co-leaders see and share the code; only the leader makes a new one.
    joinCode: read.joinCode,
    waiting: (statuses.get("requested") ?? 0) + (statuses.get("waitlisted") ?? 0),
    openReports,
    chapters: chapters.map((c) => ({
      chapterId: c.chapterId,
      hasIntro: !!c.intro,
      isReady: c.status === "ready",
      finishedCount: finished.get(c.chapterId) ?? 0,
    })),
    publishNeeds: needs,
  };
}

export type ReadPageOptions = { code?: string; billing: SeatBilling; affiliate?: AffiliateConfig };

/** GET /reads/:idOrSlug. Null is "not found": no such read, a draft that is not the viewer's, or a link-only read without its code. */
export async function readPage(
  db: Db,
  idOrSlug: string,
  viewerId: string | null,
  opts: ReadPageOptions,
): Promise<W.ReadPage | null> {
  const read = await clubsRepo.getClubByIdOrSlug(db, idOrSlug);
  // A book club or a writer's page is not a read: views.bookClubPage and views.writerPage are theirs.
  if (!read || isBookClub(read) || read.isWriter) return null;
  const seat = viewerId ? await clubsRepo.getMembership(db, read.id, viewerId) : null;
  const leads = !!seat && isActiveMember(seat.status) && canModerate(seat.role as W.SeatRole);

  if (!seat || !viewerId || !isActiveMember(seat.status) || !(read.publishedAt || leads)) {
    // Someone the leader invited, or who has asked or paid before, already knows the read: its code is not asked of them again.
    // So does a member of the book club the read belongs to.
    const known =
      (!!seat && seat.status !== "banned" && seat.status !== "left") ||
      (!!viewerId && (await isClubMember(db, read, viewerId)));
    const hidden = read.visibility === "private" && !known && opts.code !== read.joinCode;
    if (!read.publishedAt || hidden) return null;
    return {
      view: "public",
      ...(await joinPreview(db, read, opts.affiliate)),
      seat: seat ? await mySeat(db, seat) : null,
    };
  }

  const nowMs = Date.now();
  const [info, chapters, mine, lead, threads, polls, meetings] = await Promise.all([
    readInfo(db, read, opts.affiliate),
    readGate(db, viewerId, read.id, new Date(nowMs)).then((gate) =>
      gate ? readChapterItems(db, read, seat, gate) : [],
    ),
    mySeat(db, seat),
    leads ? leading(db, read, opts.billing) : null,
    readThreads(db, viewerId, read.id),
    clubsRepo.listPolls(db, read.id).then((rows) => readPolls(db, rows, viewerId)),
    clubsRepo.listMeetings(db, read.id).then((rows) => readMeetings(db, rows, viewerId)),
  ]);
  return {
    view: "seat",
    read: info,
    chapters,
    seat: mine,
    streak: read.selfPaced ? null : streakOf(chapters, nowMs),
    ...threads,
    polls,
    meetings,
    leading: lead,
  };
}
