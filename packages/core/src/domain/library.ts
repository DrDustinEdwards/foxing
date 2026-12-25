// changeBookStatus is the single write path for shelf status: it upserts user_books AND emits the events (reading -> started_book,
// finished -> finished_book + books_finished streak total + goal_met), on the core write path so web and mobile feeds stay in parity.
import { dayKey } from "@dustinedwards/site-runtime/time";
import type { Db } from "../db";
import type { UserBookStatus } from "../enums";
import { emit, type EventActor } from "../events";
import { getBookById } from "../repositories/catalog";
import * as goalsRepo from "../repositories/goals";
import * as libraryRepo from "../repositories/library";
import * as profilesRepo from "../repositories/profiles";
import { DAY_MS } from "../time";
import { domainErrors } from "./errors";
import { knownZone } from "./push";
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
