import { toDate } from "@dustinedwards/site-runtime/time";
import type { Db } from "../db";
import type { ClubMeeting, ClubMeetingRsvp, ClubPoll, ClubPollVote } from "./clubs";
import { clubMeetingRsvps, clubMeetings, clubPolls, clubPollVotes } from "../schema";
import { desc, eq } from "drizzle-orm";

export type NewClubPoll = {
  title: string;
  description?: string;
  pollType?: string;
  maxChoices?: number;
  options: { id: string; label: string; bookId?: string; startsAt?: number }[];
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
      maxChoices: input.maxChoices ?? null,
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

export async function closePoll(db: Db, id: string): Promise<ClubPoll | null> {
  const [row] = await db
    .update(clubPolls)
    .set({ isClosed: true, updatedAt: new Date() })
    .where(eq(clubPolls.id, id))
    .returning();
  return row ?? null;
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
    kind?: string;
    videoRoom?: boolean;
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
      kind: input.kind ?? "meeting",
      videoRoom: input.videoRoom ?? false,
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
