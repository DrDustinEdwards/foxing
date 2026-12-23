// A read's schedule: which chapters are in it and when each opens. Dates are exact instants, so a chapter opens at the same moment for
// everyone; the read's time zone and opening time only say which instant a date means. Only unopened chapters move.
import type { SetScheduleInput } from "@foxing/types";
import { eq } from "drizzle-orm";
import type { Db } from "../db";
import { emit, type EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import * as readsRepo from "../repositories/reads";
import { bookChapters } from "../schema";
import { requireClub, requireModerator } from "./club-guards";
import { domainErrors } from "./errors";
import { DAY_MS } from "../time";
import { chapterIsOpen } from "./read-gate";
import { assertAllowed } from "./word-filter";

type Read = clubsRepo.Club;

/** The calendar day (YYYY-MM-DD) an instant falls on in a time zone. */
export const dayOf = (at: Date, timeZone: string) => at.toLocaleDateString("en-CA", { timeZone });

/** What the clocks of a time zone show at an instant, to the minute, as if they were UTC. */
function zoneClock(timeZone: string): (ms: number) => number {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (ms) => {
    const part = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, Number(p.value)]));
    return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute);
  };
}

/** The instant a wall-clock date and time name in a time zone. */
export function zonedInstant(ymd: string, hhmm: string, timeZone: string): Date {
  const wall = Date.parse(`${ymd}T${hhmm}:00Z`);
  const shownAt = zoneClock(timeZone);
  // Twice, so a date just past a clock change takes the offset in force on that date.
  let guess = wall;
  for (let i = 0; i < 2; i++) guess = wall - (shownAt(guess) - guess);
  return new Date(guess);
}

/**
 * By pace: from the start date, each of the pace's weekdays opens its number of chapters at the read's opening time. With `after`,
 * every date is later than it: the chapters of a read that has started, or was paused, are spaced on from now and never open at once.
 */
export function paceDates(
  count: number,
  read: Pick<Read, "startsOn" | "openTime" | "timezone" | "pace">,
  after?: Date,
): Date[] {
  if (!read.startsOn) throw domainErrors.validation("Set the read's start date first.");
  const pace = read.pace ?? { chaptersPerOpening: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] };
  const dates: Date[] = [];
  const day = new Date(`${read.startsOn}T00:00:00Z`);
  // A day early, so the zone's own "today" is never skipped; the check below drops what has passed.
  if (after && after.getTime() - DAY_MS > day.getTime()) day.setTime(after.getTime() - DAY_MS);
  day.setUTCHours(0, 0, 0, 0);
  while (dates.length < count) {
    const opens = zonedInstant(day.toISOString().slice(0, 10), read.openTime, read.timezone);
    if (pace.weekdays.includes(day.getUTCDay() || 7) && (!after || opens > after)) {
      for (let i = 0; i < pace.chaptersPerOpening && dates.length < count; i++) dates.push(opens);
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return dates;
}

type Dated = { chapterId: string; opensAt: Date | null };

/**
 * Chapters in book order given their dates by pace, those that have opened keeping their own. One before the last opened chapter opens
 * with the next opened one, so a later chapter never opens first; the rest are spaced from the later of the start date and now.
 */
function byPace(chapters: Dated[], opened: (c: Dated) => boolean, read: Read, now: Date): Dated[] {
  const start = chapters.map(opened).lastIndexOf(true) + 1;
  const dates = paceDates(chapters.length - start, read, now);
  return chapters.map(({ chapterId }, i) => ({
    chapterId,
    opensAt:
      i < start ? (chapters.slice(i).find(opened)?.opensAt ?? null) : (dates[i - start] ?? null),
  }));
}

/** The schedule of a read that is over is as it was. */
function requireRunning(read: Read) {
  if (read.cancelledAt || read.finishedAt)
    throw domainErrors.conflict("This read is over, so its schedule stays as it is.");
}

/** Stores the schedule and tells the seats, when it is not the one already stored. */
async function putSchedule(db: Db, actor: EventActor, read: Read, before: Dated[], rows: Dated[]) {
  const key = (list: Dated[]) =>
    list.map((c) => `${c.chapterId} ${c.opensAt?.getTime() ?? ""}`).join();
  if (key(before) === key(rows)) return;
  await readsRepo.writeSchedule(db, read.id, rows);
  await tellSeats(db, actor, read);
}

/** Tells every seat but the one who made the change that the schedule moved. A draft has nobody to tell. */
async function tellSeats(db: Db, actor: EventActor, read: Read): Promise<void> {
  if (!read.publishedAt) return;
  const recipientIds = await clubsRepo.listActiveMemberIds(db, read.id, actor.userId);
  if (recipientIds.length === 0) return;
  await emit(db, "read.changed", actor, { recipientIds, readId: read.id, readTitle: read.name });
}

/**
 * The read's start day, opening time, pace or time zone changed: every unopened chapter is spaced again by the pace, from the later
 * of the start date and now. A read with no start date, a self-paced one and one that is over keep the dates they have.
 */
export async function respace(db: Db, actor: EventActor, read: Read, now = new Date()) {
  if (!read.startsOn || read.selfPaced || read.cancelledAt || read.finishedAt) return;
  const chapters = await readsRepo.listReadChapters(db, read.id);
  const opened = new Set<Dated>(chapters.filter((c) => chapterIsOpen(read, c, now)));
  await putSchedule(
    db,
    actor,
    read,
    chapters,
    byPace(chapters, (c) => opened.has(c), read, now),
  );
}

/**
 * The chapters in the read, in book order, each with its date: given, or worked out by pace. Only unopened chapters move or leave;
 * an open chapter keeps its own date.
 */
export async function setSchedule(
  db: Db,
  actor: EventActor,
  readId: string,
  input: SetScheduleInput,
  now = new Date(),
): Promise<void> {
  await requireModerator(db, readId, actor.userId);
  const read = await requireClub(db, readId);
  requireRunning(read);
  if (!read.currentBookId) throw domainErrors.validation("Choose the read's book first.");
  const wanted =
    "chapters" in input
      ? input.chapters.map((c) => ({
          ...c,
          opensAt: c.opensAt === null ? null : new Date(c.opensAt),
        }))
      : input.chapterIds.map((chapterId) => ({ chapterId, opensAt: null as Date | null }));
  const place = new Map(
    (
      await db
        .select({ id: bookChapters.id, position: bookChapters.position })
        .from(bookChapters)
        .where(eq(bookChapters.bookId, read.currentBookId))
    ).map((c) => [c.id, c.position]),
  );
  const places = wanted.map((c) => place.get(c.chapterId));
  if (places.some((p, i) => p === undefined || (i > 0 && p <= (places[i - 1] ?? Infinity)))) {
    throw domainErrors.validation("List this book's chapters once each, in the book's order.");
  }
  const before = await readsRepo.listReadChapters(db, readId);
  const opened = new Map(
    before.filter((c) => chapterIsOpen(read, c, now)).map((c) => [c.chapterId, c.opensAt]),
  );
  const asked = new Set(wanted.map((c) => c.chapterId));
  if ([...opened.keys()].some((id) => !asked.has(id))) {
    throw domainErrors.conflict("A chapter that has opened stays in the read.");
  }
  const kept = wanted.map((c) => ({
    chapterId: c.chapterId,
    opensAt: opened.has(c.chapterId) ? (opened.get(c.chapterId) ?? null) : c.opensAt,
  }));
  const rows =
    "chapterIds" in input && !read.selfPaced
      ? byPace(kept, (c) => opened.has(c.chapterId), read, now)
      : kept;
  const dated = rows.flatMap((r) => (r.opensAt ? [r.opensAt.getTime()] : []));
  if (dated.some((t, i) => i > 0 && t < dated[i - 1])) {
    throw domainErrors.validation("Chapters open in the book's order.");
  }
  await putSchedule(db, actor, read, before, rows);
}

/** A chapter's intro, and its date while it has not opened. */
export async function updateReadChapter(
  db: Db,
  actor: EventActor,
  readId: string,
  chapterId: string,
  patch: { intro?: string | null; opensAt?: number | null },
  now = new Date(),
): Promise<void> {
  await requireModerator(db, readId, actor.userId);
  const read = await requireClub(db, readId);
  const chapters = await readsRepo.listReadChapters(db, readId);
  const at = chapters.findIndex((c) => c.chapterId === chapterId);
  if (at < 0) throw domainErrors.notFound("Chapter not found.");
  const opensAt = patch.opensAt == null ? patch.opensAt : new Date(patch.opensAt);
  if (opensAt !== undefined) {
    requireRunning(read);
    if (chapterIsOpen(read, chapters[at], now)) {
      throw domainErrors.conflict("A chapter that has opened keeps its date.");
    }
    const before = chapters
      .slice(0, at)
      .reverse()
      .find((c) => c.opensAt)?.opensAt;
    const after = chapters.slice(at + 1).find((c) => c.opensAt)?.opensAt;
    if (opensAt && ((before && opensAt < before) || (after && opensAt > after))) {
      throw domainErrors.validation("Chapters open in the book's order.");
    }
  }
  assertAllowed(patch.intro);
  await readsRepo.setReadChapter(db, readId, chapterId, {
    ...(patch.intro !== undefined && { intro: patch.intro }),
    ...(opensAt !== undefined && { opensAt }),
  });
  if (opensAt !== undefined && opensAt?.getTime() !== chapters[at].opensAt?.getTime()) {
    await tellSeats(db, actor, read);
  }
}

/** Every chapter that has not opened moves by a number of days on the read's own calendar, at the same time of day; an open chapter never closes. */
export async function pauseRead(
  db: Db,
  actor: EventActor,
  readId: string,
  days: number,
  now = new Date(),
): Promise<void> {
  await requireModerator(db, readId, actor.userId);
  const read = await requireClub(db, readId);
  requireRunning(read);
  const shownAt = zoneClock(read.timezone);
  const later = (at: Date) => {
    const wall = new Date(shownAt(at.getTime()) + days * DAY_MS).toISOString();
    const minute = zonedInstant(wall.slice(0, 10), wall.slice(11, 16), read.timezone);
    return new Date(minute.getTime() + (at.getTime() % 60_000));
  };
  const chapters = await readsRepo.listReadChapters(db, readId);
  const rows = chapters.map(({ chapterId, opensAt }) => ({
    chapterId,
    opensAt: opensAt && opensAt > now ? later(opensAt) : opensAt,
  }));
  await putSchedule(db, actor, read, chapters, rows);
}
