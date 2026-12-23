// What a group keeps of its reading: a read's own copy of its book with everyone's shared notes, and a book club's year.
import { personName } from "@foxing/types";
import type * as W from "@foxing/types";
import { and, count, desc, eq, gte, isNotNull, isNull, lt, type SQL, sql } from "drizzle-orm";
import { inList, type Db } from "../db";
import { clubReads, isBookClub } from "../domain/book-clubs";
import { keepsakeNotes } from "../domain/note-lists";
import { readGate } from "../domain/read-gate";
import { zonedInstant } from "../domain/read-schedule";
import { localYear } from "../domain/library";
import { knownZone } from "../domain/push";
import * as clubsRepo from "../repositories/clubs";
import { getProfileSummaries } from "../repositories/profiles";
import { notBlocked } from "../repositories/safety";
import {
  annotations,
  bookChapters,
  clubMeetings,
  clubPosts,
  clubThreads,
  reactions,
} from "../schema";
import { bookRefs } from "./wire";

/** GET /reads/:id/keepsake. Null is "not found": no such read, no book, or no seat in it. */
export async function readKeepsake(
  db: Db,
  viewerId: string,
  idOrSlug: string,
): Promise<W.ReadKeepsake | null> {
  const read = await clubsRepo.getClubByIdOrSlug(db, idOrSlug);
  const gate = read && (await readGate(db, viewerId, read.id));
  const book = read?.currentBookId
    ? (await bookRefs(db, [read.currentBookId])).get(read.currentBookId)
    : null;
  if (!read || !gate?.seat || !book) return null;
  const { chapters, closed } = await keepsakeNotes(db, viewerId, gate);
  const people = new Set(chapters.flatMap((c) => c.notes.map((n) => personName(n.author))));
  return {
    read: { id: read.id, slug: read.slug, title: read.name },
    book,
    chapters: chapters.filter((c) => c.notes.length > 0),
    closed,
    people: [...people].sort((a, b) => a.localeCompare(b)),
  };
}

/** GET /clubs/:id/year/:year. No year is the one it is in the club's zone. Null is "not found": no such book club, a year to come, or the viewer is not a member. */
export async function clubYear(
  db: Db,
  viewerId: string,
  idOrSlug: string,
  asked: number | null,
  nowMs = Date.now(),
): Promise<W.ClubYear | null> {
  const club = await clubsRepo.getClubByIdOrSlug(db, idOrSlug);
  const gate = club && isBookClub(club) ? await readGate(db, viewerId, club.id) : null;
  if (!club || !gate?.talk) return null;
  const zone = knownZone(club.timezone);
  const thisYear = localYear(nowMs, zone);
  const year = asked ?? thisYear;
  if (year > thisYear) return null;
  const from = zonedInstant(`${year}-01-01`, "00:00", zone);
  const to = zonedInstant(`${year + 1}-01-01`, "00:00", zone);

  // The year's books: a read started in it, or started before and not finished before it began.
  const all = await clubReads(db, club.id, nowMs);
  const finishedIds = new Set(all.before.map((r) => r.id));
  const reads = [...all.reading, ...all.before]
    .filter((r) => r.publishedAt && r.publishedAt < to && !(r.finishedAt && r.finishedAt < from))
    .sort((a, b) => (a.publishedAt?.getTime() ?? 0) - (b.publishedAt?.getTime() ?? 0));
  const readIds = reads.map((r) => r.id);
  const scope = [club.id, ...readIds];
  const inYear = <C extends typeof clubPosts.createdAt | typeof annotations.createdAt>(at: C) =>
    and(gte(at, from), lt(at, to));

  /** The thread most was said in this year, with what was said in all of its kind. A chapter's thread has no writer of its own. */
  const busiest = (kind: SQL | undefined) =>
    db
      .select({
        id: clubThreads.id,
        title: clubThreads.title,
        readId: clubThreads.clubId,
        chapterId: clubThreads.chapterId,
        posts: count(),
        all: sql<number>`sum(count(*)) OVER ()`,
      })
      .from(clubPosts)
      .innerJoin(clubThreads, eq(clubThreads.id, clubPosts.threadId))
      .where(
        and(
          kind,
          inList(clubThreads.clubId, scope),
          eq(clubPosts.isRemoved, false),
          isNull(clubPosts.heldAt),
          eq(clubThreads.isRemoved, false),
          isNull(clubThreads.heldAt),
          inYear(clubPosts.createdAt),
        ),
      )
      .groupBy(clubThreads.id)
      .orderBy(desc(count()), clubThreads.createdAt)
      .limit(1);

  const [refs, members, [met], [argued], [longest], [shared], liked] = await Promise.all([
    bookRefs(
      db,
      reads.map((r) => r.currentBookId),
    ),
    clubsRepo.countActiveMembers(db, club.id),
    db
      .select({ n: count() })
      .from(clubMeetings)
      .where(
        and(
          inList(clubMeetings.clubId, scope),
          eq(clubMeetings.isCancelled, false),
          gte(clubMeetings.meetingDate, from),
          lt(clubMeetings.meetingDate, new Date(Math.min(to.getTime(), nowMs))),
        ),
      ),
    busiest(isNotNull(clubThreads.chapterId)),
    busiest(and(isNull(clubThreads.chapterId), notBlocked(db, viewerId, clubThreads.authorId))),
    db
      .select({ n: count() })
      .from(annotations)
      .where(
        and(
          inList(annotations.clubId, scope),
          isNull(annotations.removedAt),
          isNull(annotations.heldAt),
          inYear(annotations.createdAt),
        ),
      ),
    // The most liked passage a member shared with the club's reads this year.
    db
      .select({
        id: annotations.id,
        quote: annotations.selectedText,
        userId: annotations.userId,
        readId: annotations.clubId,
        chapterId: annotations.chapterId,
        likes: count(),
      })
      .from(annotations)
      .innerJoin(
        reactions,
        and(
          eq(reactions.targetType, "annotation"),
          eq(reactions.targetId, annotations.id),
          eq(reactions.kind, "like"),
        ),
      )
      .where(
        and(
          inList(annotations.clubId, scope),
          isNotNull(annotations.selectedText),
          isNotNull(annotations.chapterId),
          isNull(annotations.removedAt),
          isNull(annotations.heldAt),
          notBlocked(db, viewerId, annotations.userId),
          inYear(annotations.createdAt),
        ),
      )
      .groupBy(annotations.id)
      .orderBy(desc(count()), annotations.createdAt)
      .limit(1),
  ]);

  const quote = liked[0];
  const chapterIds = [argued?.chapterId, quote?.chapterId].filter((id) => id != null);
  const [titles, names, quoteGate] = await Promise.all([
    chapterIds.length
      ? db
          .select({ id: bookChapters.id, title: bookChapters.title })
          .from(bookChapters)
          .where(inList(bookChapters.id, chapterIds))
      : [],
    getProfileSummaries(db, quote ? [quote.userId] : []),
    quote?.readId ? readGate(db, viewerId, quote.readId) : null,
  ]);
  const chapterTitle = (id: string | null | undefined) =>
    titles.find((t) => t.id === id)?.title ?? "";
  const bookTitle = (readId: string | null | undefined) =>
    refs.get(reads.find((r) => r.id === readId)?.currentBookId ?? "")?.title ?? "";

  return {
    club: { id: club.id, slug: club.slug, name: club.name },
    year,
    thisYear,
    firstYear: localYear(club.createdAt.getTime(), zone),
    books: reads.flatMap((r) => {
      const book = refs.get(r.currentBookId ?? "");
      return book
        ? [
            {
              read: { id: r.id, slug: r.slug, title: r.name },
              book,
              finished: finishedIds.has(r.id),
            },
          ]
        : [];
    }),
    members,
    meetings: met?.n ?? 0,
    posts: (argued?.all ?? 0) + (longest?.all ?? 0),
    notes: shared?.n ?? 0,
    mostArgued: argued?.chapterId
      ? {
          readId: argued.readId,
          chapterId: argued.chapterId,
          chapterTitle: chapterTitle(argued.chapterId),
          bookTitle: bookTitle(argued.readId),
          posts: argued.posts,
        }
      : null,
    longestThread: longest ? { id: longest.id, title: longest.title, posts: longest.posts } : null,
    bestQuote:
      quote?.quote && quote.chapterId
        ? quoteGate?.answers(quote.chapterId).group
          ? {
              hidden: false,
              quote: quote.quote,
              by: personName(names.get(quote.userId)),
              chapterTitle: chapterTitle(quote.chapterId),
              bookTitle: bookTitle(quote.readId),
              likes: quote.likes,
            }
          : { hidden: true }
        : null,
  };
}
