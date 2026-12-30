// changeBookStatus is the single write path for shelf status: it upserts user_books AND emits the events (reading -> started_book,
// finished -> finished_book + books_finished streak total + goal_met), on the core write path so web and mobile feeds stay in parity.
import { dayKey } from "@dustinedwards/site-runtime/time";
import type { LogProgressInput } from "@foxing/types";
import type { Db } from "../db";
import type { UserBookStatus } from "../enums";
import { emit, type EventActor } from "../events";
import { getBookById } from "../repositories/catalog";
import * as goalsRepo from "../repositories/goals";
import * as libraryRepo from "../repositories/library";
import * as profilesRepo from "../repositories/profiles";
import { openTripPct } from "../repositories/read-throughs";
import { DAY_MS } from "../time";
import { domainErrors } from "./errors";
import { knownZone } from "./push";
import { chapterStart, isBehindPlace, recordPlace } from "./reader-chapters";
import { isPublicPref } from "./visibility";

/** The events a change of shelf from `before` writes; a reader who keeps their progress private is not announced. The sync path calls
 *  it too, for a change the reader made offline. */
export async function announceStatus(
  db: Db,
  actor: EventActor,
  bookId: string,
  status: UserBookStatus,
  before: string | null,
): Promise<void> {
  if (status === before || (status !== "reading" && status !== "finished")) return;
  const [book, profile] = await Promise.all([
    getBookById(db, bookId, actor.userId),
    profilesRepo.getProfileById(db, actor.userId),
  ]);
  if (book && isPublicPref(profile?.visibility?.progress))
    await emit(db, `library.status.${status}`, actor, { bookId, title: book.title });
  if (status === "finished") {
    // goal_met: a books goal whose period is running and whose finished count has reached its target. The event tells it once.
    const goals = await goalsRepo.listGoals(db, actor.userId);
    const tz = profile?.timezone ?? null;
    const now = Date.now();
    for (const g of goals) {
      if (g.type !== "books") continue;
      const { start, end } = goalsRepo.periodRange(g.periodType, g.year, g.month, g.week, tz);
      if (now < start.getTime() || now >= end.getTime()) continue;
      if ((await goalsRepo.countFinishedInPeriod(db, actor.userId, g, tz)) >= g.target) {
        await emit(db, "goal.met", actor, { goalId: g.id, target: g.target });
      }
    }
  }
}

export async function changeBookStatus(
  db: Db,
  actor: EventActor,
  bookId: string,
  status: UserBookStatus,
): Promise<libraryRepo.UserBook> {
  if (!(await getBookById(db, bookId, actor.userId)))
    throw domainErrors.notFound("Book not found.");
  const { row, before } = await libraryRepo.upsertStatus(db, actor.userId, bookId, status);

  await announceStatus(db, actor, bookId, status, before);

  return row;
}

/**
 * Where a reader says they are: in a book Foxing holds no text for, a page of their copy, a percent, or the minutes of an audiobook
 * they have listened to; in one read here, the chapter they have come to. It moves the shelf row as the reader's own place does (upsertProgress), counts the pages since the last
 * time as a reading session, so the streak and the week's pages take it, and shelves the book as finished at its end.
 */
export async function logProgress(
  db: Db,
  actor: EventActor,
  bookId: string,
  { page, percent, minutes, chapterId, back, ...copy }: LogProgressInput,
  bucket?: R2Bucket,
  /** A connected app may hold an older place than the reader's own: it goes back only when they said so. */
  fromApp = false,
): Promise<void> {
  const { userId } = actor;
  const [book, shelved] = await Promise.all([
    getBookById(db, bookId, userId),
    libraryRepo.getUserBook(db, userId, bookId),
  ]);
  if (!book || !shelved) throw domainErrors.notFound("Book not found.");
  // A book with its text here is read here, and the reader's page turns keep its place. One read away from the site comes to a chapter.
  const here = book.sourceType !== "community";
  if (here !== (chapterId !== undefined))
    throw domainErrors.conflict(
      here
        ? "Foxing keeps your place in this book as you read it."
        : "Say your page in this book, or a percent.",
    );
  const reached = chapterId ? await chapterStart(db, userId, book, chapterId, bucket) : null;

  const own = { ...shelved, ...copy };
  const pages = own.pageCountOverride ?? book.pageCount;
  const [at, of] =
    minutes !== undefined ? [minutes, own.audioMinutes] : page !== undefined ? [page, pages] : [];
  if (at !== undefined && !of)
    throw domainErrors.validation(
      minutes === undefined
        ? "Say how many pages your copy has first."
        : "Say how long the audiobook is first.",
    );
  if (at !== undefined && at > of!)
    throw domainErrors.validation("That is past the end of the book.");
  const keepCopy = async () => {
    if (Object.keys(copy).length) await libraryRepo.setCopy(db, shelved.id, copy);
  };
  const pct = reached ? reached.pct : at === undefined ? percent : (at / of!) * 100;
  if (pct === undefined) return keepCopy();

  // While a book is being read, its open trip knows how far this reading has come: a book read again starts from nothing,
  // whatever the shelf last said.
  const trip = shelved.status === "reading" ? await openTripPct(db, userId, bookId) : null;
  const before = trip ?? shelved.progressPct;
  if (fromApp && !back) {
    // In a book read again from its start, the saved position is still the last reading's.
    const byChapter =
      reached && before === shelved.progressPct
        ? await isBehindPlace(db, userId, bookId, reached.chapter)
        : null;
    if (byChapter ?? pct < before)
      throw domainErrors.conflict(
        `The reader is further on: ${Math.round(before)}% of this book. Send "back": true only if they said they went back.`,
      );
  }
  const place = { bookId, locator: reached?.locator ?? null, progressPct: pct };
  const from = fromApp ? shelved.progressPct : undefined;
  const row = await libraryRepo.upsertProgress(db, userId, place, from);
  if (!row) throw domainErrors.conflict("Their place just moved. Read the book again first.");
  await keepCopy();
  if (reached) await recordPlace(db, userId, book, reached.locator, new Date(), bucket);
  // Going back is a correction, not reading. Forward with no page count is still a day read: the session has no pages.
  if (pct > before) {
    const pageAt = (p: number) => (pages ? Math.round((p / 100) * pages) : 0);
    await recordReadingSession(db, {
      userId,
      bookId,
      startedAt: new Date(),
      pagesRead: pageAt(pct) - pageAt(before),
    });
  }
  if (pct >= 100 && row.status !== "finished")
    await changeBookStatus(db, actor, bookId, "finished");
}

/** The reader's calendar day as a number, one more for each day. */
export const localDay = (atMs: number, timezone: string | null): number =>
  Math.round(Date.parse(`${dayKey(new Date(atMs), knownZone(timezone))}T00:00:00Z`) / DAY_MS);

/** A reader's own calendar day as a date: its UTC fields are their year, month, and day (a Worker's own clock is UTC too). */
export const localDate = (atMs: number, timezone: string | null): Date =>
  new Date(localDay(atMs, timezone) * DAY_MS);

/** The year it is on a reader's own calendar. */
export const localYear = (atMs: number, timezone: string | null): number =>
  localDate(atMs, timezone).getUTCFullYear();

export interface StreakState {
  current: number;
  longest: number;
  lastDay: number | null;
}

/** Same day changes nothing, the next extends the streak, a gap restarts it at 1; an older session (an offline one arriving late) changes nothing. */
export function nextStreak(prev: StreakState, day: number): StreakState {
  if (prev.lastDay !== null && day <= prev.lastDay) return prev;
  const current = prev.lastDay !== null && day === prev.lastDay + 1 ? prev.current + 1 : 1;
  return { current, longest: Math.max(prev.longest, current), lastDay: day };
}

export async function recordReadingSession(
  db: Db,
  session: Parameters<typeof goalsRepo.saveSession>[1],
): Promise<void> {
  const { userId, startedAt } = session;
  const [row, profile] = await Promise.all([
    goalsRepo.getStreak(db, userId),
    profilesRepo.getProfileById(db, userId),
  ]);
  const tz = profile?.timezone ?? null;
  const last = row?.lastReadDate ? localDay(row.lastReadDate.getTime(), tz) : null;
  const next = nextStreak(
    { current: row?.currentStreak ?? 0, longest: row?.longestStreak ?? 0, lastDay: last },
    localDay(startedAt.getTime(), tz),
  );
  await goalsRepo.saveSession(db, session, {
    currentStreak: next.current,
    longestStreak: next.longest,
    lastReadDate: next.lastDay === last ? (row?.lastReadDate ?? null) : startedAt,
  });
}
