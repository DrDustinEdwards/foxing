// What a book club keeps besides its talk: the books it wants to read, each with its pitch; books that fit what its members read; the
// books it has finished and how members rated them; its goal for the year; and what is coming up. The want list is a reading list
// row kept in the name of the club's maker (clubs.want_list_id), which the reader's own list pages never show.
import type * as W from "@foxing/types";
import { dayKey } from "@dustinedwards/site-runtime/time";
import { and, count, eq, gte, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { z } from "zod";
import type { EventActor } from "../events";
import { inList, type Db } from "../db";
import * as clubsRepo from "../repositories/clubs";
import { getProfileSummaries } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import {
  clubMeetings,
  clubPosts,
  clubs,
  clubThreads,
  diaryEntries,
  profiles,
  readingListBooks,
  readingLists,
} from "../schema";
import type { addWantedInput } from "../validators/reads";
import { isPublicPref } from "./visibility";
import { bookRefs } from "../views/wire";
import { clubReads, requireBookClub } from "./book-clubs";
import { domainErrors } from "./errors";
import { canModerate, isActiveMember } from "./membership";
import { DAY_MS } from "../time";
import { knownZone } from "./push";
import { finishedAtMs, usableBook } from "./reads";
import { groupRecommendations } from "./recommendations";
import { assertAllowed } from "./word-filter";

type Row = clubsRepo.Club;
const WANT_LIMIT = 100;
const SUGGESTIONS = 6;
const YEAR_MS = 366 * DAY_MS;

async function member(db: Db, clubId: string, userId: string) {
  const club = await requireBookClub(db, clubId);
  const seat = await clubsRepo.getMembership(db, clubId, userId);
  if (!seat || !isActiveMember(seat.status)) throw domainErrors.notFound("Book club not found.");
  return { club, leads: canModerate(seat.role as W.SeatRole) };
}

const wanted = (db: Db, listId: string) =>
  db
    .select()
    .from(readingListBooks)
    .where(eq(readingListBooks.listId, listId))
    .orderBy(readingListBooks.addedAt);

/** Any member puts a book on the list, with a line on why. A book is on it once. */
export async function addWanted(
  db: Db,
  actor: EventActor,
  clubId: string,
  input: z.infer<typeof addWantedInput>,
): Promise<void> {
  const { club } = await member(db, clubId, actor.userId);
  assertAllowed(input.pitch);
  await usableBook(db, actor.userId, input.bookId);
  let listId = club.wantListId;
  if (!listId) {
    // The first list named on the club is its list: of two made at once, the other goes.
    const id = nanoid();
    await db.batch([
      db
        .insert(readingLists)
        .values({ id, userId: club.creatorId, title: "Books we want to read" }),
      db
        .update(clubs)
        .set({ wantListId: id })
        .where(and(eq(clubs.id, clubId), isNull(clubs.wantListId))),
      db
        .delete(readingLists)
        .where(
          and(
            eq(readingLists.id, id),
            sql`NOT EXISTS (SELECT 1 FROM clubs WHERE id = ${clubId} AND want_list_id = ${id})`,
          ),
        ),
    ]);
    listId = (await requireBookClub(db, clubId)).wantListId!;
  }
  const have = await wanted(db, listId);
  const taken = () => domainErrors.conflict("That book is already on the list.");
  if (have.some((row) => row.bookId === input.bookId)) throw taken();
  if (have.length >= WANT_LIMIT)
    throw domainErrors.quota(`The list holds ${WANT_LIMIT} books. Take one off first.`);
  // Two members adding the same book at once: the second finds it there.
  const added = await db
    .insert(readingListBooks)
    .values({
      listId,
      bookId: input.bookId,
      note: input.pitch || null,
      addedBy: actor.userId,
      addedAt: new Date(),
    })
    .onConflictDoNothing()
    .returning({ id: readingListBooks.id });
  if (added.length === 0) throw taken();
}

/** Whoever put a book on the list takes it off, and so do the club's leaders. */
export async function removeWanted(db: Db, actor: EventActor, clubId: string, bookId: string) {
  const { club, leads } = await member(db, clubId, actor.userId);
  const row = club.wantListId
    ? (await wanted(db, club.wantListId)).find((r) => r.bookId === bookId)
    : undefined;
  if (!row) throw domainErrors.notFound("That book is not on the list.");
  if (!leads && row.addedBy !== actor.userId)
    throw domainErrors.forbidden("Only whoever added a book, or a leader, can take it off.");
  await db.delete(readingListBooks).where(eq(readingListBooks.id, row.id));
}

async function record(db: Db, club: Row, finished: Row[], nowMs: number) {
  const ids = finished.map((r) => r.id);
  const [spans, books, rated, [talk], [met]] = await Promise.all([
    readsRepo.chapterSpans(db, ids),
    bookRefs(
      db,
      finished.map((r) => r.currentBookId),
    ),
    ids.length === 0
      ? []
      : db
          .select({
            readId: diaryEntries.clubId,
            average: sql<number>`avg(${diaryEntries.ratingHalf})`,
            ratings: count(),
          })
          .from(diaryEntries)
          .where(and(inList(diaryEntries.clubId, ids), isNotNull(diaryEntries.ratingHalf)))
          .groupBy(diaryEntries.clubId),
    db
      .select({ n: count() })
      .from(clubPosts)
      .innerJoin(clubThreads, eq(clubThreads.id, clubPosts.threadId))
      .innerJoin(clubs, eq(clubs.id, clubThreads.clubId))
      .where(
        and(
          or(eq(clubs.id, club.id), eq(clubs.clubId, club.id)),
          eq(clubPosts.isRemoved, false),
          isNull(clubPosts.heldAt),
        ),
      ),
    db
      .select({ n: count() })
      .from(clubMeetings)
      .where(
        and(
          eq(clubMeetings.clubId, club.id),
          isNull(clubMeetings.cancelledAt),
          lte(clubMeetings.meetingDate, new Date(nowMs)),
        ),
      ),
  ]);
  const ratings = new Map(rated.map((r) => [r.readId, r]));
  const list: W.ClubRecordBook[] = finished.flatMap((r) => {
    const book = books.get(r.currentBookId ?? "");
    const rating = ratings.get(r.id);
    return book
      ? {
          read: { id: r.id, slug: r.slug },
          book,
          finishedAt: finishedAtMs(r, spans.get(r.id)),
          averageHalf: rating ? Math.round(rating.average * 10) / 10 : null,
          ratings: rating?.ratings ?? 0,
        }
      : [];
  });
  list.sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  const best = list
    .filter((b) => b.averageHalf !== null)
    .sort((a, b) => (b.averageHalf ?? 0) - (a.averageHalf ?? 0) || b.ratings - a.ratings)
    .slice(0, 3);
  return { books: list, best, comments: talk.n, meetings: met.n };
}

async function comingUp(db: Db, club: Row, reading: Row[], nowMs: number) {
  const until = nowMs + YEAR_MS;
  const [meetings, spans] = await Promise.all([
    db
      .select({ title: clubMeetings.title, at: clubMeetings.meetingDate })
      .from(clubMeetings)
      .where(
        and(
          eq(clubMeetings.clubId, club.id),
          isNull(clubMeetings.cancelledAt),
          gte(clubMeetings.meetingDate, new Date(nowMs)),
        ),
      ),
    readsRepo.chapterSpans(
      db,
      reading.map((r) => r.id),
    ),
  ]);
  const out: W.ClubComingUp[] = meetings.map((m) => ({
    kind: "meeting",
    at: m.at.getTime(),
    title: m.title,
    readSlug: null,
  }));
  for (const r of reading) {
    const span = spans.get(r.id);
    const readSlug = r.slug ?? r.id;
    if (span?.first) out.push({ kind: "start", at: span.first.getTime(), title: r.name, readSlug });
    // The last chapter is a date of its own only when it opens after the first, and every chapter has its date.
    if (span?.first && span.last && span.last > span.first && span.dated === span.count)
      out.push({ kind: "end", at: span.last.getTime(), title: r.name, readSlug });
  }
  return out.filter((e) => e.at >= nowMs && e.at <= until).sort((a, b) => a.at - b.at);
}

/** Books for the club: the reader's own ranking run over the members who share their reading, without what the club has read, is reading or already wants. */
async function suggestions(db: Db, clubId: string, exclude: (string | null)[]) {
  const ids = await clubsRepo.listActiveMemberIds(db, clubId);
  if (ids.length === 0) return [];
  const prefs = await db
    .select({ id: profiles.id, visibility: profiles.visibility })
    .from(profiles)
    .where(inList(profiles.id, ids));
  const sharing = prefs.filter((p) => isPublicPref(p.visibility?.progress)).map((p) => p.id);
  if (sharing.length === 0) return [];
  const recs = await groupRecommendations(
    db,
    sharing.slice(0, 30),
    new Set(exclude.filter((id): id is string => !!id)),
    SUGGESTIONS,
  );
  return recs.map(({ bookId, reason, ...book }) => ({
    book: {
      id: bookId,
      slug: book.slug,
      title: book.title,
      author: book.author,
      coverUrl: book.coverUrl,
    },
    reason,
  }));
}

/** GET /clubs/:id/shelf, for a member. */
export async function clubShelf(
  db: Db,
  clubId: string,
  viewerId: string,
  nowMs = Date.now(),
): Promise<W.ClubShelf> {
  const { club, leads } = await member(db, clubId, viewerId);
  const [reads, rows] = await Promise.all([
    clubReads(db, clubId, nowMs),
    club.wantListId ? wanted(db, club.wantListId) : [],
  ]);
  const [books, people, done, ahead, suggested] = await Promise.all([
    bookRefs(
      db,
      rows.map((r) => r.bookId),
    ),
    getProfileSummaries(
      db,
      rows.flatMap((r) => r.addedBy ?? []),
    ),
    record(db, club, reads.before, nowMs),
    comingUp(db, club, reads.reading, nowMs),
    suggestions(db, clubId, [
      ...rows.map((r) => r.bookId),
      ...[...reads.reading, ...reads.before, ...reads.drafts].map((r) => r.currentBookId),
    ]),
  ]);
  const zone = knownZone(club.timezone);
  const yearOf = (ms: number) => Number(dayKey(new Date(ms), zone).slice(0, 4));
  const year = yearOf(nowMs);
  return {
    want: rows.flatMap((r) => {
      const book = books.get(r.bookId);
      return book
        ? {
            book,
            pitch: r.note,
            addedBy: (r.addedBy && people.get(r.addedBy)) || null,
            canRemove: leads || r.addedBy === viewerId,
          }
        : [];
    }),
    suggestions: suggested,
    record: done,
    goal: club.goalBooks
      ? {
          books: club.goalBooks,
          year,
          finished: done.books.filter((b) => b.finishedAt !== null && yearOf(b.finishedAt) === year)
            .length,
        }
      : null,
    comingUp: ahead,
  };
}
