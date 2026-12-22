// A read's schedule: which chapters are in it and when each opens. Dates are exact instants, so a chapter opens at the same moment for
// everyone; the read's time zone and opening time only say which instant a date means. Only unopened chapters move.
import { eq } from "drizzle-orm";
import type { Db } from "../db";
import type { EventActor } from "../events";
import type * as clubsRepo from "../repositories/clubs";
import * as readsRepo from "../repositories/reads";
import { bookChapters } from "../schema";
import type { SetScheduleInput } from "../validators/reads";
import { requireClub, requireModerator } from "./club-guards";
import { domainErrors } from "./errors";

type Read = clubsRepo.Club;

/** The instant a wall-clock date and time name in a time zone. */
export function zonedInstant(ymd: string, hhmm: string, timeZone: string): Date {
  const wall = Date.parse(`${ymd}T${hhmm}:00Z`);
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const shownAt = (ms: number) => {
    const part = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, Number(p.value)]));
    return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute);
  };
  // Twice, so a date just past a clock change takes the offset in force on that date.
  let guess = wall;
  for (let i = 0; i < 2; i++) guess = wall - (shownAt(guess) - guess);
  return new Date(guess);
}

/** By pace: from the start date, each of the pace's weekdays opens its number of chapters at the read's opening time. */
export function paceDates(
  count: number,
  read: Pick<Read, "startsOn" | "openTime" | "timezone" | "pace">,
): Date[] {
  if (!read.startsOn) throw domainErrors.validation("Set the read's start date first.");
  const pace = read.pace ?? { chaptersPerOpening: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] };
  const dates: Date[] = [];
  const day = new Date(`${read.startsOn}T00:00:00Z`);
  while (dates.length < count) {
    if (pace.weekdays.includes(day.getUTCDay() || 7)) {
      const opens = zonedInstant(day.toISOString().slice(0, 10), read.openTime, read.timezone);
      for (let i = 0; i < pace.chaptersPerOpening && dates.length < count; i++) dates.push(opens);
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return dates;
}

const isOpened = (read: Read, opensAt: Date | null, now: Date) =>
  !!read.publishedAt && (read.selfPaced || (opensAt !== null && opensAt <= now));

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
  const opened = new Map(
    (await readsRepo.listReadChapters(db, readId))
      .filter((c) => isOpened(read, c.opensAt, now))
      .map((c) => [c.chapterId, c.opensAt]),
  );
  const asked = new Set(wanted.map((c) => c.chapterId));
  if ([...opened.keys()].some((id) => !asked.has(id))) {
    throw domainErrors.conflict("A chapter that has opened stays in the read.");
  }
  const byPace = "chapterIds" in input && !read.selfPaced ? paceDates(wanted.length, read) : null;
  const rows = wanted.map((c, i) => ({
    chapterId: c.chapterId,
    opensAt: opened.has(c.chapterId)
      ? (opened.get(c.chapterId) ?? null)
      : (byPace?.[i] ?? c.opensAt),
  }));
  const dated = rows.flatMap((r) => (r.opensAt ? [r.opensAt.getTime()] : []));
  if (dated.some((t, i) => i > 0 && t < dated[i - 1])) {
    throw domainErrors.validation("Chapters open in the book's order.");
  }
  await readsRepo.writeSchedule(db, readId, rows);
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
    if (isOpened(read, chapters[at].opensAt, now)) {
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
  await readsRepo.setReadChapter(db, readId, chapterId, {
    ...(patch.intro !== undefined && { intro: patch.intro }),
    ...(opensAt !== undefined && { opensAt }),
  });
}

/** Every chapter that has not opened moves by a number of days; an open chapter never closes. */
export async function pauseRead(
  db: Db,
  actor: EventActor,
  readId: string,
  days: number,
  now = new Date(),
): Promise<void> {
  await requireModerator(db, readId, actor.userId);
  await readsRepo.moveUnopened(db, readId, now, days);
}
