import { toDate } from "@dustinedwards/site-runtime/time";
import type { Db } from "../db";
import type { ClubMeeting, ClubMeetingRsvp, ClubPoll, ClubPollVote } from "./clubs";
import { SEATED } from "../domain/membership";
import {
  clubMeetingRsvps,
  clubMeetings,
  clubMembers,
  clubPolls,
  clubPollVotes,
  clubs,
  profiles,
} from "../schema";
import { and, desc, eq, gt, inArray, isNull, lte, ne, or } from "drizzle-orm";

export type NewClubPoll = {
  title: string;
  description?: string;
  pollType?: string;
  options: { id: string; label: string; bookId?: string }[];
  closesAt?: number;
};

export async function createPoll(
  db: Db,
  clubId: string,
  createdBy: string,
  input: NewClubPoll,
): Promise<ClubPoll> {
  const [row] = await db
    .insert(clubPolls)
    .values({
      clubId,
      createdBy,
      title: input.title,
      description: input.description ?? null,
      pollType: input.pollType ?? "single",
      options: input.options,
      closesAt: toDate(input.closesAt),
    })
    .returning();
  return row;
}

export async function getPollById(db: Db, id: string): Promise<ClubPoll | null> {
  const [row] = await db.select().from(clubPolls).where(eq(clubPolls.id, id)).limit(1);
  return row ?? null;
}

export async function listPolls(db: Db, clubId: string): Promise<ClubPoll[]> {
  return db
    .select()
    .from(clubPolls)
    .where(eq(clubPolls.clubId, clubId))
    .orderBy(desc(clubPolls.createdAt));
}

export async function upsertVote(
  db: Db,
  pollId: string,
  userId: string,
  ranks: string[],
): Promise<void> {
  await db
    .insert(clubPollVotes)
    .values({ pollId, userId, ranks })
    .onConflictDoUpdate({
      target: [clubPollVotes.pollId, clubPollVotes.userId],
      set: { ranks },
    });
}

export async function listVotes(db: Db, pollId: string): Promise<ClubPollVote[]> {
  return db.select().from(clubPollVotes).where(eq(clubPollVotes.pollId, pollId));
}

/** Null when the poll was closed already. */
export async function closePoll(db: Db, id: string): Promise<ClubPoll | null> {
  const [row] = await db
    .update(clubPolls)
    .set({ isClosed: true, updatedAt: new Date() })
    .where(and(eq(clubPolls.id, id), eq(clubPolls.isClosed, false)))
    .returning();
  return row ?? null;
}

/** Open polls whose closing time has come. */
export async function listPollsDue(db: Db, nowMs: number): Promise<ClubPoll[]> {
  return db
    .select()
    .from(clubPolls)
    .where(and(eq(clubPolls.isClosed, false), lte(clubPolls.closesAt, new Date(nowMs))));
}

export type MeetingSeat = {
  meeting: ClubMeeting;
  groupName: string;
  userId: string;
  timezone: string | null;
};

/** Every seat of each meeting that starts in a span of time, but not who said they are not going or turned the group's bell down. */
export async function listMeetingSeats(
  db: Db,
  fromMs: number,
  toMs: number,
): Promise<MeetingSeat[]> {
  return db
    .select({
      meeting: clubMeetings,
      groupName: clubs.name,
      userId: clubMembers.userId,
      timezone: profiles.timezone,
    })
    .from(clubMeetings)
    .innerJoin(clubs, eq(clubs.id, clubMeetings.clubId))
    .innerJoin(
      clubMembers,
      and(eq(clubMembers.clubId, clubMeetings.clubId), inArray(clubMembers.status, SEATED)),
    )
    .innerJoin(profiles, eq(profiles.id, clubMembers.userId))
    .leftJoin(
      clubMeetingRsvps,
      and(
        eq(clubMeetingRsvps.meetingId, clubMeetings.id),
        eq(clubMeetingRsvps.userId, clubMembers.userId),
      ),
    )
    .where(
      and(
        eq(clubMeetings.isCancelled, false),
        eq(clubMembers.notify, "all"),
        gt(clubMeetings.meetingDate, new Date(fromMs)),
        lte(clubMeetings.meetingDate, new Date(toMs)),
        or(isNull(clubMeetingRsvps.status), ne(clubMeetingRsvps.status, "not_going")),
      ),
    );
}

export async function createMeeting(
  db: Db,
  clubId: string,
  createdBy: string,
  input: {
    title: string;
    description?: string;
    bookId?: string;
    meetingDate: number;
    endDate?: number;
    meetingType?: string;
    locationName?: string;
    locationAddress?: string;
    locationUrl?: string;
    isRecurring?: boolean;
    recurrenceRule?: string;
    rsvpLimit?: number;
  },
): Promise<ClubMeeting> {
  const [row] = await db
    .insert(clubMeetings)
    .values({
      clubId,
      createdBy,
      title: input.title,
      description: input.description ?? null,
      bookId: input.bookId ?? null,
      meetingDate: new Date(input.meetingDate),
      endDate: toDate(input.endDate),
      meetingType: input.meetingType ?? "virtual",
      locationName: input.locationName ?? null,
      locationAddress: input.locationAddress ?? null,
      locationUrl: input.locationUrl ?? null,
      isRecurring: input.isRecurring ?? false,
      recurrenceRule: input.recurrenceRule ?? null,
      rsvpLimit: input.rsvpLimit ?? null,
    })
    .returning();
  return row;
}

export async function getMeetingById(db: Db, id: string): Promise<ClubMeeting | null> {
  const [row] = await db.select().from(clubMeetings).where(eq(clubMeetings.id, id)).limit(1);
  return row ?? null;
}

export async function listMeetings(db: Db, clubId: string): Promise<ClubMeeting[]> {
  return db
    .select()
    .from(clubMeetings)
    .where(eq(clubMeetings.clubId, clubId))
    .orderBy(clubMeetings.meetingDate);
}

export async function cancelMeeting(db: Db, id: string): Promise<ClubMeeting | null> {
  const [row] = await db
    .update(clubMeetings)
    .set({ isCancelled: true, cancelledAt: new Date(), updatedAt: new Date() })
    .where(eq(clubMeetings.id, id))
    .returning();
  return row ?? null;
}

export async function upsertRsvp(
  db: Db,
  meetingId: string,
  userId: string,
  status: string,
): Promise<void> {
  const now = new Date();
  await db
    .insert(clubMeetingRsvps)
    .values({ meetingId, userId, status, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [clubMeetingRsvps.meetingId, clubMeetingRsvps.userId],
      set: { status, updatedAt: now },
    });
}

export async function listRsvps(db: Db, meetingId: string): Promise<ClubMeetingRsvp[]> {
  return db.select().from(clubMeetingRsvps).where(eq(clubMeetingRsvps.meetingId, meetingId));
}
