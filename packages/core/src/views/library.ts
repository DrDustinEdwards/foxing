// Library views in their /api/v1 wire shape (@foxing/types), one function per view, called by the web loader in-process and by the
// matching GET route, so first paint and refetch are the same object.
import { decodeCursor, encodeCursor } from "@dustinedwards/site-runtime/d1";
import type * as W from "@foxing/types";
import type { Db } from "../db";
import * as annotationsRepo from "../repositories/annotations";
import { genreLabel, toGenres } from "../repositories/catalog/facets";
import * as goalsRepo from "../repositories/goals";
import * as libraryRepo from "../repositories/library";
import * as notificationsRepo from "../repositories/notifications";
import * as profilesRepo from "../repositories/profiles";
import * as vocabularyRepo from "../repositories/vocabulary";
import { localDay } from "../domain/library";
import type { LibraryQuery } from "../validators/library";
import { ms, pageFrom } from "./wire";
import { DAY_MS } from "../time";

const LIBRARY_PAGE = 60;

export async function library(
  db: Db,
  userId: string,
  { status, sort = "updated", cursor }: LibraryQuery,
): Promise<W.LibraryPage> {
  const [{ rows, nextCursor }, counts] = await Promise.all([
    pageFrom(cursor, LIBRARY_PAGE, (limit, offset) =>
      libraryRepo.listLibrary(db, userId, { status, sort }, limit, offset),
    ),
    libraryRepo.countLibrary(db, userId),
  ]);
  return {
    books: rows.map((e) => ({
      ...e,
      status: e.status as W.ShelfStatus,
      updatedAt: e.updatedAt.getTime(),
      finishedAt: ms(e.finishedAt),
      fileStatus: e.fileStatus as W.FileStatus | null,
    })),
    counts,
    nextCursor,
  };
}

const shelfOf = ({ id, name, description, isPublic }: libraryRepo.CustomShelf): W.Shelf => ({
  id,
  name,
  description,
  isPublic,
});

export async function shelves(db: Db, userId: string): Promise<W.Shelf[]> {
  return (await libraryRepo.listShelves(db, userId)).map(shelfOf);
}

export async function shelfDetail(
  db: Db,
  userId: string,
  shelfId: string,
): Promise<W.ShelfDetail | null> {
  const shelf = await libraryRepo.getShelf(db, userId, shelfId);
  if (!shelf) return null;
  const books = await libraryRepo.listShelfBooks(db, userId, shelfId);
  return {
    shelf: shelfOf(shelf),
    books: books.map((b) => ({
      id: b.bookId,
      slug: b.slug,
      title: b.title,
      author: b.author,
      coverUrl: b.coverUrl,
      progressPct: b.progressPct ?? 0,
      updatedAt: ms(b.updatedAt) ?? 0,
      readable: b.readable,
      fileStatus: b.fileStatus as W.FileStatus | null,
      fileProblem: b.fileProblem,
    })),
  };
}

export async function goals(db: Db, userId: string): Promise<W.GoalWithProgress[]> {
  const profile = await profilesRepo.getProfileById(db, userId);
  const rows = await goalsRepo.goalsWithProgress(db, userId, profile?.timezone ?? null);
  return rows.map(({ goal, progress }) => ({
    goal: {
      id: goal.id,
      type: goal.type,
      target: goal.target,
      periodType: goal.periodType as W.Goal["periodType"],
      year: goal.year,
      month: goal.month,
      week: goal.week,
    },
    progress: goal.type === "books" ? progress : 0,
  }));
}

export async function streak(
  db: Db,
  userId: string,
  now = Date.now(),
  known?: Pick<profilesRepo.Profile, "timezone"> | null,
): Promise<W.Streak> {
  const [s, profile, finished, highlights, notes, words] = await Promise.all([
    goalsRepo.getStreak(db, userId),
    known ?? profilesRepo.getProfileById(db, userId),
    libraryRepo.countFinishedBooks(db, userId, userId),
    annotationsRepo.countHighlights(db, userId),
    annotationsRepo.countNotes(db, userId),
    vocabularyRepo.countSavedWords(db, userId),
  ]);
  const tz = profile?.timezone ?? null;
  const lapsed = !s?.lastReadDate || localDay(now, tz) - localDay(s.lastReadDate.getTime(), tz) > 1;
  return {
    currentStreak: lapsed ? 0 : (s?.currentStreak ?? 0),
    longestStreak: s?.longestStreak ?? 0,
    totalBooksFinished: finished,
    totalHighlights: highlights,
    totalNotes: notes,
    totalPagesRead: s?.totalPagesRead ?? 0,
    totalWordsLookedUp: words,
    lastReadDate: ms(s?.lastReadDate),
  };
}

export async function finishedSpread(
  db: Db,
  userId: string,
  viewerId: string | null,
  year: number,
  timezone: string | null = null,
): Promise<Pick<W.ReadingStats, "monthly" | "genres">> {
  // A day either side, so a finish late on Dec 31 or early on Jan 1 in the reader's own zone is read, then each
  // finish is placed by its local calendar day: the same day the streak counts.
  const finished = await libraryRepo.listFinishedInRangeForStats(
    db,
    userId,
    viewerId,
    Date.UTC(year, 0, 1) - DAY_MS,
    Date.UTC(year + 1, 0, 1) + DAY_MS,
  );
  const monthly = Array<number>(12).fill(0);
  const genreCounts = new Map<string, number>();
  for (const b of finished) {
    if (!b.finishedAt) continue;
    const local = new Date(localDay(b.finishedAt.getTime(), timezone) * DAY_MS);
    if (local.getUTCFullYear() !== year) continue;
    monthly[local.getUTCMonth()] += 1;
    for (const slug of toGenres(b.subjects)) {
      const name = genreLabel(slug);
      genreCounts.set(name, (genreCounts.get(name) ?? 0) + 1);
    }
  }
  return {
    monthly,
    genres: [...genreCounts.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6),
  };
}

export async function stats(
  db: Db,
  userId: string,
  now = Date.now(),
  known?: Pick<profilesRepo.Profile, "timezone"> | null,
): Promise<W.ReadingStats> {
  // Every bucket is a day in the reader's own timezone, as the streak is: `day` is that calendar day's UTC
  // midnight, so a client reading it as a UTC date gets the reader's date.
  const profile = known ?? (await profilesRepo.getProfileById(db, userId));
  const tz = profile?.timezone ?? null;
  const today = localDay(now, tz) * DAY_MS;
  const year = new Date(today).getUTCFullYear();
  const weekStart = today - 6 * DAY_MS;
  const [finishedThisYear, goals, spread, s, sessions] = await Promise.all([
    goalsRepo.countFinishedInPeriod(db, userId, { periodType: "year", year }, tz),
    goalsRepo.listGoals(db, userId),
    finishedSpread(db, userId, userId, year, tz),
    streak(db, userId, now, profile),
    // A day earlier than the local week start: UTC+14 is a day ahead of UTC.
    goalsRepo.listSessionsSince(db, userId, weekStart - DAY_MS),
  ]);

  const week = Array.from({ length: 7 }, (_, i) => ({
    day: weekStart + i * DAY_MS,
    read: false,
    minutes: 0,
    pages: 0,
  }));
  for (const session of sessions) {
    const start = session.startedAt.getTime();
    const slot = week[localDay(start, tz) - weekStart / DAY_MS];
    if (!slot) continue;
    // As the streak counts it: progress said by hand has no end time, so minutes cannot say whether a day was read.
    slot.read = true;
    slot.pages += session.pagesRead;
    if (session.endedAt) slot.minutes += Math.round((session.endedAt.getTime() - start) / 60_000);
  }

  return {
    year,
    finishedThisYear,
    ...spread,
    booksYearGoalTarget:
      goals.find((g) => g.type === "books" && g.periodType === "year" && g.year === year)?.target ??
      null,
    streak: s,
    week,
  };
}

export async function vocabulary(db: Db, userId: string): Promise<W.VocabularyWord[]> {
  const rows = await vocabularyRepo.listWords(db, userId);
  return rows.map((w) => ({
    id: w.id,
    bookId: w.bookId,
    bookTitle: w.bookTitle,
    word: w.word,
    definition: w.definition,
    contextSentence: w.contextSentence,
    mastered: w.mastered,
    lookedUpAt: w.lookedUpAt.getTime(),
  }));
}

export async function myBook(db: Db, userId: string, bookId: string): Promise<W.MyBookState> {
  const [row, shelfIds] = await Promise.all([
    libraryRepo.getUserBook(db, userId, bookId),
    libraryRepo.shelfIdsForBook(db, userId, bookId),
  ]);
  return {
    status: (row?.status as W.ShelfStatus | undefined) ?? null,
    progressPct: row?.progressPct ?? 0,
    progress: row?.progress ?? null,
    shelfIds,
    startedAt: ms(row?.startedAt),
    finishedAt: ms(row?.finishedAt),
    pageCountOverride: row?.pageCountOverride ?? null,
    format: (row?.format as W.BookFormat | null | undefined) ?? null,
    audioMinutes: row?.audioMinutes ?? null,
  };
}

export async function notifications(
  db: Db,
  userId: string,
  opts: { cursor?: string | null; limit?: number } = {},
): Promise<W.NotificationsPage> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const [rows, unread] = await Promise.all([
    // One more than the page, to know whether another follows.
    notificationsRepo.listForUser(db, userId, {
      cursor: decodeCursor(opts.cursor),
      limit: limit + 1,
    }),
    notificationsRepo.unreadCount(db, userId),
  ]);
  const page = rows.slice(0, limit);
  const last = rows.length > limit ? page[page.length - 1] : undefined;
  return {
    notifications: page.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      data: n.data ?? {},
      isRead: n.isRead,
      createdAt: n.createdAt.getTime(),
    })),
    unread,
    nextCursor: last ? encodeCursor(last.createdAt.getTime(), last.id) : null,
  };
}
