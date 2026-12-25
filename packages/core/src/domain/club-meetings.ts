// A read's or a book club's meetings, by the gate: a seat sees them and answers; the people leading, the member who started one in
// a book club, change it or call it off; its host changes it. Each change raises the meeting's revision and tells the people it touches.
import type { MeetingRepeat, CreateMeetingInput, UpdateMeetingInput } from "@foxing/types";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { emit, type EventActor } from "../events";
import { inList, type Db } from "../db";
import * as clubsRepo from "../repositories/clubs";
import { bookChapters, clubs, clubThreads } from "../schema";
import { clubLets, isBookClub } from "./book-clubs";
import { mayEnd, requireClub, requireModerator, seatIn, type SeatBilling } from "./club-guards";
import { requireFreeRsvp } from "./club-money";
import { domainErrors } from "./errors";
import { isActiveMember } from "./membership";
import { tellHost } from "./meeting-host";
import { knownZone } from "./push";
import { zonedInstant } from "./read-schedule";
import { each } from "./settle";
import { assertMayHost } from "./video-rooms";
import { assertAllowed } from "./word-filter";

type Meeting = clubsRepo.ClubMeeting;
type Club = clubsRepo.Club;
type Scope = "one" | "following" | undefined;
/** A repeat makes this many meetings: the first and the next three. */
const REPEATS = 4;

async function found(db: Db, meetingId: string): Promise<Meeting> {
  const meeting = await clubsRepo.getMeetingById(db, meetingId);
  if (!meeting) throw domainErrors.notFound("Meeting not found.");
  return meeting;
}

/** Its host changes a meeting's details and ticks who came. Calling it off and its price are not the host's (mayEnd). */
async function mayChange(db: Db, userId: string, meeting: Meeting) {
  if (meeting.hostId === userId) await seatIn(db, userId, meeting.clubId, "post");
  else await mayEnd(db, userId, meeting.clubId, meeting.createdBy);
}

/**
 * Calling off a meeting that has begun gives every ticket back, and so would moving it to a later day first: only the leaders do
 * either.
 */
async function leadersOnceBegun(db: Db, userId: string, meeting: Meeting) {
  if (meeting.meetingDate.getTime() <= Date.now())
    await requireModerator(db, meeting.clubId, userId);
}

/** The same weekday and clock time `n` repeats on, in the time zone of whoever set the meeting. */
function repeatOf(first: Date, repeat: MeetingRepeat, n: number, timeZone: string): Date {
  const part = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(first)
      .map((p) => [p.type, p.value]),
  );
  const [y, m, d] = [Number(part.year), Number(part.month) - 1, Number(part.day)];
  // Monthly keeps the day of the month, or the month's last day when it is shorter.
  const day =
    repeat === "monthly"
      ? new Date(Date.UTC(y, m + n, Math.min(d, new Date(Date.UTC(y, m + n + 1, 0)).getUTCDate())))
      : new Date(Date.UTC(y, m, d + n * (repeat === "weekly" ? 7 : 14)));
  const at = zonedInstant(day.toISOString().slice(0, 10), `${part.hour}:${part.minute}`, timeZone);
  // The wall clock is read to the minute; the seconds are the first meeting's.
  return new Date(at.getTime() + (first.getTime() % 60_000));
}

/**
 * What the input sets, checked against the club: the host has a seat, the end follows the start, and the chapters it discusses are
 * a run of one read's book (in a read, that read; in a book club, a read of the club).
 */
async function checked(
  db: Db,
  club: Club,
  input: Omit<UpdateMeetingInput, "weeksLater">,
  was?: Meeting,
): Promise<Partial<clubsRepo.MeetingValues>> {
  assertAllowed(input.title, input.description, input.locationName, input.locationAddress);
  const { scope: _scope, meetingDate, endDate, hostId, discussesReadId: readId, ...plain } = input;
  const set: Partial<clubsRepo.MeetingValues> = { ...plain };
  if (meetingDate !== undefined) set.meetingDate = new Date(meetingDate);
  if (endDate !== undefined) set.endDate = endDate === null ? null : new Date(endDate);
  // A new start alone keeps the meeting as long as it was.
  else if (set.meetingDate && was?.endDate)
    set.endDate = new Date(
      was.endDate.getTime() + set.meetingDate.getTime() - was.meetingDate.getTime(),
    );
  const starts = set.meetingDate ?? was?.meetingDate;
  const ends = set.endDate === undefined ? was?.endDate : set.endDate;
  if (starts && ends && ends <= starts)
    throw domainErrors.validation("A meeting ends after it starts.");

  if (hostId !== undefined) {
    const seat = hostId ? await clubsRepo.getMembership(db, club.id, hostId) : null;
    if (hostId && !isActiveMember(seat?.status))
      throw domainErrors.validation("The host has to be a member.");
    set.hostId = hostId;
  }

  if (
    readId !== undefined ||
    input.fromChapterId !== undefined ||
    input.toChapterId !== undefined
  ) {
    const from = input.fromChapterId === undefined ? was?.fromChapterId : input.fromChapterId;
    const to = (input.toChapterId === undefined ? was?.toChapterId : input.toChapterId) ?? from;
    const read = isBookClub(club)
      ? await ownRead(db, club.id, readId === undefined ? was?.readId : readId)
      : club;
    if ((from || to) && !read)
      throw domainErrors.validation("Choose the read these chapters are in.");
    if (from && to && read) await chapterRun(db, read, from, to);
    set.readId = isBookClub(club) || from ? (read?.id ?? null) : null;
    set.fromChapterId = from ?? null;
    set.toChapterId = from ? (to ?? null) : null;
  }
  return set;
}

async function ownRead(db: Db, clubId: string, readId: string | null | undefined) {
  if (!readId) return null;
  const read = await clubsRepo.getClubById(db, readId);
  if (!read || read.clubId !== clubId)
    throw domainErrors.validation("That read is not this club's.");
  // The form's list (discussable) leaves these out too.
  if (!read.publishedAt || read.cancelledAt)
    throw domainErrors.validation(
      "A meeting discusses a read that is open, never a draft or a canceled one.",
    );
  return read;
}

async function chapterRun(db: Db, read: Club, from: string, to: string) {
  const rows = await db
    .select({ id: bookChapters.id, position: bookChapters.position })
    .from(bookChapters)
    .where(
      and(inArray(bookChapters.id, [from, to]), eq(bookChapters.bookId, read.currentBookId ?? "")),
    );
  const at = (id: string) => rows.find((r) => r.id === id)?.position;
  const [first, last] = [at(from), at(to)];
  if (first === undefined || last === undefined || last < first)
    throw domainErrors.validation("Choose chapters of this read's book, the first one first.");
}

/** Everyone seated but the person acting and, for a meeting already answered, the people who said they are not coming. */
async function tell(db: Db, actor: EventActor, club: Club, meeting: Meeting, news?: string) {
  let recipientIds = await clubsRepo.listActiveMemberIds(db, club.id, actor.userId);
  // A new meeting's host is told that it is theirs (tellHost), which says as much.
  if (!news) recipientIds = recipientIds.filter((id) => id !== meeting.hostId);
  else {
    const out = new Set(
      (await clubsRepo.listRsvps(db, meeting.id))
        .filter((r) => r.status === "not_going")
        .map((r) => r.userId),
    );
    recipientIds = recipientIds.filter((id) => !out.has(id));
  }
  await emit(db, "club.meeting.created", actor, {
    recipientIds,
    clubId: club.id,
    clubName: club.name,
    meetingTitle: meeting.title,
    meetingId: meeting.id,
    news,
  });
}

/**
 * A meeting, or with `repeat` this one and the next three. In a book club any member sets one, unless its leader keeps that to
 * the leaders; in a read, its leaders. A video room needs its host to lead either way. A date
 * already past records a meeting that happened: only the people leading enter one, it does not repeat and nobody is told.
 */
export async function createMeeting(
  db: Db,
  actor: EventActor,
  readId: string,
  input: CreateMeetingInput,
): Promise<Meeting> {
  const club = await requireClub(db, readId);
  const past = input.meetingDate < Date.now();
  const anyMember = clubLets(club, "schedule") && !past && !input.videoRoom;
  await seatIn(db, actor.userId, readId, anyMember ? "post" : "leads");
  if (input.videoRoom) await assertMayHost(db, actor.userId, readId);
  const { repeat, ...rest } = input;
  const set = await checked(db, club, rest);
  const first = { meetingType: "virtual", ...set, title: input.title } as clubsRepo.MeetingValues;
  const zone = knownZone(actor.timezone ?? club.timezone);
  const length = first.endDate ? first.endDate.getTime() - first.meetingDate.getTime() : null;
  const seriesId = repeat && !past ? crypto.randomUUID() : null;
  const rows = Array.from({ length: seriesId ? REPEATS : 1 }, (_, n) => {
    if (n === 0 || !repeat) return { ...first, seriesId, recurrenceRule: seriesId && repeat };
    const meetingDate = repeatOf(first.meetingDate, repeat, n, zone);
    return {
      ...first,
      meetingDate,
      endDate: length === null ? null : new Date(meetingDate.getTime() + length),
      // The chapters are the first meeting's; each later one is given its own.
      fromChapterId: null,
      toChapterId: null,
      seriesId,
      recurrenceRule: repeat,
    };
  }).map((row) => ({ ...row, isRecurring: !!seriesId }));
  const [meeting] = await clubsRepo.createMeetings(db, readId, actor.userId, rows);
  if (!past) {
    await tellHost(db, actor, club, meeting);
    await tell(db, actor, club, meeting);
  }
  return meeting;
}

const WHERE_AND_WHEN = [
  "meetingDate",
  "endDate",
  "meetingType",
  "locationName",
  "locationAddress",
  "locationUrl",
] as const;

/**
 * A change to a meeting, or with scope `following` to it and each later meeting of its repeat (a new date moves them all by as
 * much; the chapters stay each meeting's own). A new time or place is told to everyone who has not said they are not coming.
 */
export async function updateMeeting(
  db: Db,
  actor: EventActor,
  meetingId: string,
  { weeksLater, ...input }: UpdateMeetingInput,
): Promise<Meeting> {
  const meeting = await found(db, meetingId);
  // The host's turn is this meeting alone: the later ones may be someone else's.
  if (input.scope === "following")
    await mayEnd(db, actor.userId, meeting.clubId, meeting.createdBy);
  else await mayChange(db, actor.userId, meeting);
  const club = await requireClub(db, meeting.clubId);
  if (weeksLater)
    input.meetingDate = repeatOf(
      meeting.meetingDate,
      "weekly",
      weeksLater,
      knownZone(actor.timezone ?? club.timezone),
    ).getTime();
  if (input.meetingDate !== undefined && +input.meetingDate !== meeting.meetingDate.getTime()) {
    await leadersOnceBegun(db, actor.userId, meeting);
    // As on making one: only the people leading enter a meeting that already happened.
    if (+input.meetingDate < Date.now()) await requireModerator(db, meeting.clubId, actor.userId);
  }
  if (meeting.isCancelled) throw domainErrors.conflict("This meeting was called off.");
  const set = await checked(db, club, input, meeting);
  const moved = set.meetingDate ? set.meetingDate.getTime() - meeting.meetingDate.getTime() : 0;
  const length =
    set.endDate === undefined
      ? undefined
      : set.endDate && set.endDate.getTime() - (set.meetingDate ?? meeting.meetingDate).getTime();

  const changed = await clubsRepo.updateMeeting(db, meeting.id, set);
  // More places: the people waiting take them, longest-waiting first.
  if (set.rsvpLimit !== undefined) await seatWaiting(db, actor, club, changed);
  if (input.scope === "following") {
    const {
      readId: _r,
      fromChapterId: _f,
      toChapterId: _t,
      meetingDate: _d,
      endDate: _e,
      ...shared
    } = set;
    for (const later of await clubsRepo.listFollowing(db, meeting)) {
      if (later.id === meeting.id || later.isCancelled) continue;
      const starts = new Date(later.meetingDate.getTime() + moved);
      const ends =
        length === undefined
          ? later.endDate && new Date(later.endDate.getTime() + moved)
          : length === null
            ? null
            : new Date(starts.getTime() + length);
      const next = await clubsRepo.updateMeeting(db, later.id, {
        ...shared,
        meetingDate: starts,
        endDate: ends,
      });
      if (set.rsvpLimit !== undefined) await seatWaiting(db, actor, club, next);
    }
  }
  const upcoming = changed.meetingDate.getTime() > Date.now();
  if (upcoming && changed.hostId !== meeting.hostId) await tellHost(db, actor, club, changed);
  if (
    upcoming &&
    WHERE_AND_WHEN.some(
      (key) => String(set[key] ?? "") !== String(meeting[key] ?? "") && set[key] !== undefined,
    )
  )
    await tell(db, actor, club, changed, moved ? "A meeting moved" : "A meeting changed");
  return changed;
}

/** `actor` is whoever gave the place up or made more of them, and is never told so; null when the five-minute job moves the line. */
async function seatWaiting(db: Db, actor: EventActor | null, club: Club, meeting: Meeting) {
  // A ticket is what says "going" where there is one, so nobody is moved up into a place they have not paid for.
  if (meeting.priceCents && !meeting.costCents) return;
  for (;;) {
    const userId = await clubsRepo.seatNextWaiting(db, meeting);
    if (!userId) return;
    if (userId === actor?.userId) continue;
    await emit(db, "club.meeting.created", actor ?? { userId }, {
      recipientIds: [userId],
      clubId: club.id,
      clubName: club.name,
      meetingTitle: meeting.title,
      meetingId: meeting.id,
      news: "A place opened: you are going",
    });
  }
}

/**
 * Someone with no seat in the club any more keeps no place in its meetings, and each line moves up. Run by the five-minute job, so
 * it follows a seat that ended any way: left, removed, unpaid, or an account deleted.
 */
export async function freeMeetingPlaces(db: Db, now = new Date()): Promise<void> {
  await clubsRepo.endRsvpsWithoutSeat(db, now);
  await each(
    "meeting_place",
    await clubsRepo.listMeetingsWithLine(db, now),
    (meeting) => meeting.id,
    async (meeting) => seatWaiting(db, null, await requireClub(db, meeting.clubId), meeting),
  );
}

/** Calls a meeting off, or with scope `following` it and each later meeting of its repeat, and tells the people who might come. */
export async function cancelMeeting(
  db: Db,
  actor: EventActor,
  meetingId: string,
  billing: SeatBilling,
  scope?: Scope,
): Promise<Meeting> {
  const meeting = await found(db, meetingId);
  await mayEnd(db, actor.userId, meeting.clubId, meeting.createdBy);
  if (!meeting.isCancelled) await leadersOnceBegun(db, actor.userId, meeting);
  const all = scope === "following" ? await clubsRepo.listFollowing(db, meeting) : [meeting];
  const off = { isCancelled: true, cancelledAt: new Date() };
  const now = all.filter((m) => !m.isCancelled);
  for (const each of now) Object.assign(each, await clubsRepo.updateMeeting(db, each.id, off));
  if (now.length > 0 && meeting.meetingDate.getTime() > Date.now())
    await tell(
      db,
      actor,
      await requireClub(db, meeting.clubId),
      now[0],
      now.length > 1 ? "Meetings called off" : "A meeting was called off",
    );
  // Called off first, so nothing more is sold for them; then every ticket and share goes back. Each meeting is tried, the first
  // failure is then thrown, and asking again finishes the refunds that failed.
  const failed: unknown[] = [];
  for (const { id } of all)
    await billing.closeMeetingBilling(id).catch((err: unknown) => failed.push(err));
  if (failed.length > 0) throw failed[0];
  return all.find((m) => m.id === meeting.id) ?? meeting;
}

/** An answer, and what the person is bringing. "going" past the limit joins the waiting list; a place given up goes to its first. */
export async function rsvpMeeting(
  db: Db,
  actor: EventActor,
  meetingId: string,
  input: { status: string; bringing?: string | null },
  billing: SeatBilling,
): Promise<{ status: string }> {
  const meeting = await found(db, meetingId);
  await seatIn(db, actor.userId, meeting.clubId, "post");
  if (meeting.isCancelled) throw domainErrors.conflict("This meeting was called off.");
  if (meeting.meetingDate.getTime() < Date.now())
    throw domainErrors.conflict("This meeting has already happened.");
  assertAllowed(input.bringing);
  await requireFreeRsvp(db, meeting, actor.userId, input.status);
  if (input.status === "not_going") await billing.refundTicket(meetingId, actor.userId);
  const set = {
    status: input.status,
    ...(input.bringing !== undefined && { bringing: input.bringing || null }),
  };
  const status = await clubsRepo.upsertRsvp(db, meetingId, actor.userId, set, meeting.rsvpLimit);
  if (status !== "going" && meeting.rsvpLimit != null)
    await seatWaiting(db, actor, await requireClub(db, meeting.clubId), meeting);
  return { status };
}

/** Who came, ticked afterwards by the people who run the meeting. */
export async function markAttended(
  db: Db,
  actor: EventActor,
  meetingId: string,
  input: { userId: string; attended: boolean },
): Promise<Meeting> {
  const meeting = await found(db, meetingId);
  await mayChange(db, actor.userId, meeting);
  const seat = await clubsRepo.getMembership(db, meeting.clubId, input.userId);
  if (!isActiveMember(seat?.status)) throw domainErrors.validation("That person is not a member.");
  await clubsRepo.setAttended(db, meetingId, input.userId, input.attended);
  return meeting;
}

/** A meeting's own thread, made the first time someone opens it. It is the meeting's, so whoever called the meeting is its author. */
export async function meetingThread(
  db: Db,
  actor: EventActor,
  meetingId: string,
): Promise<{ threadId: string }> {
  const meeting = await found(db, meetingId);
  await seatIn(db, actor.userId, meeting.clubId, "post");
  const made = await db
    .insert(clubThreads)
    .values({
      clubId: meeting.clubId,
      authorId: meeting.createdBy,
      title: meeting.title,
      meetingId,
    })
    .onConflictDoNothing({ target: clubThreads.meetingId })
    .returning({ id: clubThreads.id, isRemoved: clubThreads.isRemoved });
  const [thread] = made.length
    ? made
    : await db
        .select({ id: clubThreads.id, isRemoved: clubThreads.isRemoved })
        .from(clubThreads)
        .where(eq(clubThreads.meetingId, meetingId));
  if (thread.isRemoved) throw domainErrors.conflict("The leaders took this meeting's thread down.");
  return { threadId: thread.id };
}

/** The reads a book club's meeting can discuss (never a draft or a canceled one), and a read's own chapters, for the form. */
export async function discussable(db: Db, club: Club) {
  const reads = isBookClub(club)
    ? await db
        .select({ id: clubs.id, title: clubs.name, bookId: clubs.currentBookId })
        .from(clubs)
        .where(
          and(eq(clubs.clubId, club.id), isNotNull(clubs.publishedAt), isNull(clubs.cancelledAt)),
        )
    : [{ id: club.id, title: club.name, bookId: club.currentBookId }];
  const bookIds = reads.flatMap((r) => (r.bookId ? [r.bookId] : []));
  const chapters = bookIds.length
    ? await db
        .select({ id: bookChapters.id, bookId: bookChapters.bookId, title: bookChapters.title })
        .from(bookChapters)
        .where(and(inList(bookChapters.bookId, bookIds), eq(bookChapters.isBody, true)))
        .orderBy(bookChapters.position)
    : [];
  return reads.map((r) => ({
    id: r.id,
    title: r.title,
    chapters: chapters.filter((c) => c.bookId === r.bookId).map(({ id, title }) => ({ id, title })),
  }));
}
