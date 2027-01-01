import { toDate } from "@dustinedwards/site-runtime/time";
import { inList, insertChunks, type Db } from "../db";
import {
  type ClubMeeting,
  type ClubMeetingRsvp,
  type ClubPoll,
  type ClubPollVote,
  live,
} from "./clubs";
import { SEATED } from "../domain/membership";
import {
  clubMeetingRsvps,
  clubMeetings,
  clubMembers,
  clubPolls,
  clubPollVotes,
  clubs,
  notifications,
  profiles,
} from "../schema";
import {
  and,
  desc,
  eq,
  exists,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";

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

/** A group's newest polls. */
export async function listPolls(db: Db, clubId: string): Promise<ClubPoll[]> {
  return db
    .select()
    .from(clubPolls)
    .where(eq(clubPolls.clubId, clubId))
    .orderBy(desc(clubPolls.createdAt))
    .limit(100);
}

/** Writes a ballot while the poll is open, checked by the write itself so none lands after the count. False when it is closed. */
export async function upsertVote(
  db: Db,
  pollId: string,
  userId: string,
  ranks: string[],
): Promise<boolean> {
  const now = Date.now();
  const { meta } = await db.run(sql`
    INSERT INTO club_poll_votes (poll_id, user_id, ranks, created_at)
    SELECT id, ${userId}, ${JSON.stringify(ranks)}, ${now} FROM club_polls
    WHERE id = ${pollId} AND is_closed = 0 AND (closes_at IS NULL OR closes_at > ${now})
    ON CONFLICT (poll_id, user_id) DO UPDATE SET ranks = excluded.ranks`);
  return meta.changes > 0;
}

export async function listVotes(db: Db, ...pollIds: string[]): Promise<ClubPollVote[]> {
  return db.select().from(clubPollVotes).where(inList(clubPollVotes.pollId, pollIds));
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

/** Open polls whose closing time came in a span of time, in a group that is live. */
export async function listPollsDue(db: Db, fromMs: number, toMs: number): Promise<ClubPoll[]> {
  return db
    .select(getTableColumns(clubPolls))
    .from(clubPolls)
    .innerJoin(clubs, and(eq(clubs.id, clubPolls.clubId), live))
    .where(
      and(
        eq(clubPolls.isClosed, false),
        gt(clubPolls.closesAt, new Date(fromMs)),
        lte(clubPolls.closesAt, new Date(toMs)),
      ),
    );
}

export type MeetingSeat = {
  meeting: ClubMeeting;
  groupName: string;
  userId: string;
  timezone: string | null;
  notify: string;
};

/**
 * Every seat of each meeting that starts in a span of time and has no notification with this key yet, but not the people who said
 * they are not going. A meeting of a group that is not live has none.
 */
export async function listMeetingSeats(
  db: Db,
  fromMs: number,
  toMs: number,
  keyEnd: string,
): Promise<MeetingSeat[]> {
  // The start time is in the key, so a meeting that moves is reminded of again at its new time.
  const key = sql`'meeting:' || ${clubMeetings.id} || ${`${keyEnd}:`} || ${clubMeetings.meetingDate}`;
  return db
    .select({
      meeting: clubMeetings,
      groupName: clubs.name,
      userId: clubMembers.userId,
      timezone: profiles.timezone,
      notify: clubMembers.notify,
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
        live,
        gt(clubMeetings.meetingDate, new Date(fromMs)),
        lte(clubMeetings.meetingDate, new Date(toMs)),
        or(isNull(clubMeetingRsvps.status), ne(clubMeetingRsvps.status, "not_going")),
        notExists(
          db
            .select({ one: sql`1` })
            .from(notifications)
            .where(
              and(eq(notifications.userId, clubMembers.userId), eq(notifications.dedupeKey, key)),
            ),
        ),
      ),
    );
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
  if (rows.length === 0) return [];
  const [first, ...rest] = insertChunks(
    rows.map((row) => ({ ...row, clubId, createdBy })),
    (some) => db.insert(clubMeetings).values(some).returning(),
  );
  return (await db.batch([first, ...rest])).flat();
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
 * An answer. With a limit, "going" past it becomes "waitlisted" (someone already going keeps the place), decided inside the one statement so two people cannot take the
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
  // A paid ticket holds its seat whatever its owner has answered since.
  const taken = sql`(SELECT count(*) FROM (
    SELECT r.user_id FROM club_meeting_rsvps r WHERE r.meeting_id = ${meetingId} AND r.status = 'going'
    UNION SELECT o.user_id FROM orders o WHERE o.meeting_id = ${meetingId} AND o.price_kind = 'once' AND o.status IN ('paid', 'past_due', 'disputed')
  ) WHERE user_id != ${userId})`;
  const seated = sql`EXISTS (SELECT 1 FROM club_meeting_rsvps r WHERE r.meeting_id = ${meetingId} AND r.user_id = ${userId} AND r.status = 'going')`;
  const status =
    set.status === "going" && limit != null
      ? sql<string>`CASE WHEN ${taken} >= ${limit} AND NOT ${seated} THEN 'waitlisted' ELSE 'going' END`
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

const toCome = (now: Date) =>
  and(gt(clubMeetings.meetingDate, now), eq(clubMeetings.isCancelled, false));

/** Each group's next meeting. */
export async function nextMeetings(db: Db, clubIds: string[], now: Date) {
  if (clubIds.length === 0) return [];
  const rows = await db
    .select()
    .from(clubMeetings)
    .where(and(inList(clubMeetings.clubId, clubIds), toCome(now)))
    .orderBy(clubMeetings.meetingDate);
  const seen = new Set<string>();
  return rows.filter((m) => !seen.has(m.clubId) && seen.add(m.clubId));
}

/** Whoever said they would or might come to a meeting ahead, or waits for a place, and has no seat in its club, is no longer coming. */
export async function endRsvpsWithoutSeat(db: Db, now: Date): Promise<void> {
  const seated = db
    .select({ userId: clubMembers.userId })
    .from(clubMembers)
    .where(
      and(
        eq(clubMembers.clubId, clubMeetings.clubId),
        eq(clubMembers.userId, clubMeetingRsvps.userId),
        inArray(clubMembers.status, SEATED),
      ),
    );
  const theirs = db
    .select({ id: clubMeetings.id })
    .from(clubMeetings)
    .where(and(eq(clubMeetings.id, clubMeetingRsvps.meetingId), toCome(now), notExists(seated)));
  await db
    .update(clubMeetingRsvps)
    .set({ status: "not_going", updatedAt: now })
    .where(and(inArray(clubMeetingRsvps.status, ["going", "maybe", "waitlisted"]), exists(theirs)));
}

/** The meetings ahead that people wait for a place in. */
export async function listMeetingsWithLine(db: Db, now: Date): Promise<ClubMeeting[]> {
  return db
    .selectDistinct(getTableColumns(clubMeetings))
    .from(clubMeetings)
    .innerJoin(
      clubMeetingRsvps,
      and(
        eq(clubMeetingRsvps.meetingId, clubMeetings.id),
        eq(clubMeetingRsvps.status, "waitlisted"),
      ),
    )
    .innerJoin(clubs, and(eq(clubs.id, clubMeetings.clubId), live))
    .where(toCome(now));
}

/** A meeting's answers, the longest-standing first. */
export async function listRsvps(db: Db, meetingId: string): Promise<ClubMeetingRsvp[]> {
  return db
    .select()
    .from(clubMeetingRsvps)
    .where(eq(clubMeetingRsvps.meetingId, meetingId))
    .orderBy(clubMeetingRsvps.updatedAt);
}
