import { toDate } from "@dustinedwards/site-runtime/time";
import type { Db } from "../db";
import type { ClubMeeting, ClubMeetingRsvp, ClubPoll, ClubPollVote } from "./clubs";
import { clubMeetingRsvps, clubMeetings, clubPolls, clubPollVotes } from "../schema";
import { and, desc, eq, gte, sql } from "drizzle-orm";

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

export type MeetingValues = Omit<
  typeof clubMeetings.$inferInsert,
  "id" | "clubId" | "createdBy" | "createdAt" | "updatedAt"
>;

/** One meeting, or the meetings of one repeat. */
export async function createMeetings(
  db: Db,
  clubId: string,
  createdBy: string,
  rows: MeetingValues[],
): Promise<ClubMeeting[]> {
  return db
    .insert(clubMeetings)
    .values(rows.map((row) => ({ ...row, clubId, createdBy })))
    .returning();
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

/** This meeting and, of the same repeat, each one after it that has not been called off. */
export async function listFollowing(db: Db, meeting: ClubMeeting): Promise<ClubMeeting[]> {
  if (!meeting.seriesId) return [meeting];
  return db
    .select()
    .from(clubMeetings)
    .where(
      and(
        eq(clubMeetings.seriesId, meeting.seriesId),
        gte(clubMeetings.meetingDate, meeting.meetingDate),
        eq(clubMeetings.isCancelled, false),
      ),
    )
    .orderBy(clubMeetings.meetingDate);
}

/** A change to a meeting: each one raises its revision, so a calendar that holds the meeting takes the change. */
export async function updateMeeting(
  db: Db,
  id: string,
  set: Partial<MeetingValues>,
): Promise<ClubMeeting> {
  const [row] = await db
    .update(clubMeetings)
    .set({ ...set, revision: sql`${clubMeetings.revision} + 1`, updatedAt: new Date() })
    .where(eq(clubMeetings.id, id))
    .returning();
  return row;
}

/**
 * An answer. With a limit, "going" past it becomes "waitlisted", decided inside the one statement so two people cannot take the
 * last place. `updatedAt` moves only when the status does, so the waiting list is in the order people joined it.
 */
export async function upsertRsvp(
  db: Db,
  meetingId: string,
  userId: string,
  set: { status: string; bringing?: string | null },
  limit: number | null = null,
): Promise<string> {
  const now = new Date();
  const taken = sql`(SELECT count(*) FROM club_meeting_rsvps r WHERE r.meeting_id = ${meetingId} AND r.status = 'going' AND r.user_id != ${userId})`;
  const status =
    set.status === "going" && limit != null
      ? sql<string>`CASE WHEN ${taken} >= ${limit} THEN 'waitlisted' ELSE 'going' END`
      : sql<string>`${set.status}`;
  const [row] = await db
    .insert(clubMeetingRsvps)
    .values({ meetingId, userId, ...set, status, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [clubMeetingRsvps.meetingId, clubMeetingRsvps.userId],
      set: {
        ...set,
        status,
        updatedAt: sql`CASE WHEN ${clubMeetingRsvps.status} = ${status} THEN ${clubMeetingRsvps.updatedAt} ELSE ${now.getTime()} END`,
      },
    })
    .returning({ status: clubMeetingRsvps.status });
  return row.status;
}

/** Whether a member came, ticked by the people running the meeting. */
export async function setAttended(
  db: Db,
  meetingId: string,
  userId: string,
  attended: boolean,
): Promise<void> {
  await db
    .insert(clubMeetingRsvps)
    .values({ meetingId, userId, status: "none", attended })
    .onConflictDoUpdate({
      target: [clubMeetingRsvps.meetingId, clubMeetingRsvps.userId],
      set: { attended },
    });
}

/** The first person waiting takes a place that opened. Null when nobody waits or no place is open. */
export async function seatNextWaiting(
  db: Db,
  meeting: Pick<ClubMeeting, "id" | "rsvpLimit">,
): Promise<string | null> {
  const open = sql`(SELECT count(*) FROM club_meeting_rsvps r WHERE r.meeting_id = ${meeting.id} AND r.status = 'going') < ${meeting.rsvpLimit ?? 1e9}`;
  const first = sql`(SELECT r.user_id FROM club_meeting_rsvps r WHERE r.meeting_id = ${meeting.id} AND r.status = 'waitlisted' ORDER BY r.updated_at, r.created_at LIMIT 1)`;
  const [row] = await db
    .update(clubMeetingRsvps)
    .set({ status: "going", updatedAt: new Date() })
    .where(
      and(eq(clubMeetingRsvps.meetingId, meeting.id), eq(clubMeetingRsvps.userId, first), open),
    )
    .returning({ userId: clubMeetingRsvps.userId });
  return row?.userId ?? null;
}

/** A meeting's answers, the longest-standing first. */
export async function listRsvps(db: Db, meetingId: string): Promise<ClubMeetingRsvp[]> {
  return db
    .select()
    .from(clubMeetingRsvps)
    .where(eq(clubMeetingRsvps.meetingId, meetingId))
    .orderBy(clubMeetingRsvps.updatedAt);
}
