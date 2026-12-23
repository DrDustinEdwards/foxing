// A meeting's video room: who may come in, and when. The room hangs on the meeting row (club_meetings.video_room); there is no second
// schedule. Every rule Dustin agreed to (rebuild-plan.md section 5, 2026-12-22 12:00 PM) is checked here before the video service is
// asked for anything, so a browser holds a token only after all of them passed:
//
// | rule                                              | where                                         |
// | only for a scheduled meeting, 15 minutes early    | `clock`: early, and ended at the cap          |
// | only the host starts it, and the host has Plus    | `joinRoom`: the host's first join opens it    |
// | private clubs only                                | `refusalFor`                                  |
// | 18 and over                                       | `refusalFor`: the existing "I am 18 or older" |
// | members only, joined at least a day before        | `seated` and `refusalFor`                     |
// | removed for abuse loses video everywhere          | `refusalFor`: profiles.video_removed_at       |
// | the host removes a person from the call           | `removeFromRoom`, kept on the RSVP row        |
// | a cap on people, on length, on rooms per club     | ROOM_MAX_PEOPLE, ROOM_MAX_MS, ROOMS_PER_MONTH |
// | waiting room, no recording, no screen sharing     | the presets (video/presets.ts)                |
// | microphones and cameras off on entry              | the room screen joins with both off           |
// | a report button in the call                       | `reportInCall`, into the reports table        |
import type { RoomJoin, RoomRefusalCode, RoomState, RoomStatus, MeetingKind } from "@foxing/types";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { and, asc, eq, gte, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import type { Db } from "../db";
import type { EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { getProfileById, type Profile } from "../repositories/profiles";
import * as safetyRepo from "../repositories/safety";
import { clubMeetingRsvps, clubMeetings, clubMembers, profiles, reports } from "../schema";
import type { CreateReportInput } from "../validators/social";
import { type RoomClient, ROOM_MAX_PEOPLE, roomsNotSetUp } from "../video";
import { DomainError, domainErrors } from "./errors";
import { readGate } from "./read-gate";

/** The host may open the room this long before the meeting's time. */
const ROOM_EARLY_MS = 15 * 60_000;
/** A room never runs longer than this past the meeting's time, whatever end the meeting names. */
export const ROOM_MAX_MS = 2 * 60 * 60_000;
/** How long someone must have been a member before they may come into a room. Leaders are not held to it. */
const MEMBER_FOR_MS = 24 * 60 * 60_000;
/** The rooms one club may open in any 30 days. */
export const ROOMS_PER_MONTH = 8;
const MONTH_MS = 30 * 24 * 60 * 60_000;

type Meeting = clubsRepo.ClubMeeting;
type Rsvp = clubsRepo.ClubMeetingRsvp;

const NO_MEETING = "Meeting not found.";

/** When the room may open and when it ends. */
export function roomHours(meeting: Pick<Meeting, "meetingDate" | "endDate">) {
  const start = meeting.meetingDate.getTime();
  const end = Math.min(meeting.endDate?.getTime() ?? Infinity, start + ROOM_MAX_MS);
  return { opensAt: start - ROOM_EARLY_MS, endsAt: Math.max(end, start) };
}

function clock(meeting: Meeting, now: Date): RoomState {
  const { opensAt, endsAt } = roomHours(meeting);
  if (meeting.roomClosedAt || now.getTime() >= endsAt) return "ended";
  if (now.getTime() < opensAt) return "early";
  return meeting.roomOpenedAt ? "open" : "waiting_for_host";
}

const refusals: Record<Exclude<RoomRefusalCode, "video_not_set_up">, (m: string) => DomainError> = {
  plus_required: (m) => new DomainError("plus_required", m, 403),
  adult_required: () => domainErrors.adultRequired(),
  forbidden: (m) => domainErrors.forbidden(m),
  conflict: (m) => domainErrors.conflict(m),
};

const refuse = <C extends keyof typeof refusals>(code: C, message: string) => ({ code, message });

/** A video meeting and this person's seat in its club. Anyone without a seat is told there is no such meeting. */
async function seated(db: Db, userId: string, meetingId: string) {
  const meeting = await clubsRepo.getMeetingById(db, meetingId);
  if (!meeting?.videoRoom) throw domainErrors.notFound(NO_MEETING);
  const [gate, club, profile, [member], [rsvp]] = await Promise.all([
    readGate(db, userId, meeting.clubId),
    clubsRepo.getClubById(db, meeting.clubId),
    getProfileById(db, userId),
    db
      .select({ joinedAt: clubMembers.joinedAt })
      .from(clubMembers)
      .where(and(eq(clubMembers.clubId, meeting.clubId), eq(clubMembers.userId, userId))),
    db
      .select()
      .from(clubMeetingRsvps)
      .where(and(eq(clubMeetingRsvps.meetingId, meetingId), eq(clubMeetingRsvps.userId, userId))),
  ]);
  if (!gate?.talk || !club || !profile) throw domainErrors.notFound(NO_MEETING);
  // The host is whoever made the meeting, for as long as they lead the club.
  const isHost = gate.leads && meeting.createdBy === userId;
  return { meeting, club, profile, gate, isHost, joinedAt: member?.joinedAt ?? null, rsvp };
}

type Seated = Awaited<ReturnType<typeof seated>> & { rsvp: Rsvp | undefined };

/** Whether this person may ever use video: an adult, not suspended, not removed from video for abuse. */
function personRefusal(profile: Profile) {
  if (profile.isSuspended || profile.videoRemovedAt)
    return refuse("forbidden", "You cannot use video rooms on Foxing.");
  if (!profile.adultConfirmedAt)
    return refuse("adult_required", "Video rooms are for readers 18 or older.");
  return null;
}

/** Why this person may not come into this meeting's room, or null. The clock is not asked here. */
function refusalFor(s: Seated, now: Date) {
  if (s.meeting.isCancelled) return refuse("conflict", "This meeting was called off.");
  if (s.club.visibility !== "private")
    return refuse("forbidden", "Video rooms are for private clubs only for now.");
  const person = personRefusal(s.profile);
  if (person) return person;
  if (s.rsvp?.roomRemovedAt) return refuse("forbidden", "The host removed you from this call.");
  // Muted by a leader, or the read was canceled: nothing more is said there, on camera either.
  if (!s.gate.post) return refuse("forbidden", "You cannot join this club's calls right now.");
  if (!s.gate.leads && (!s.joinedAt || now.getTime() - s.joinedAt.getTime() < MEMBER_FOR_MS))
    return refuse("forbidden", "You can join a call once you have been a member for a day.");
  return null;
}

export async function roomStatus(
  db: Db,
  userId: string,
  meetingId: string,
  now: Date = new Date(),
): Promise<RoomStatus> {
  const s = await seated(db, userId, meetingId);
  const state = clock(s.meeting, now);
  return {
    meetingId,
    readId: s.meeting.clubId,
    title: s.meeting.title,
    kind: s.meeting.kind as MeetingKind,
    state,
    ...roomHours(s.meeting),
    isHost: s.isHost,
    refusal: await refusalNow(db, s, state, now),
  };
}

/** Why this person may not host a room in this club, or null. */
function hostRefusal(club: Pick<Seated["club"], "visibility">, profile: Profile) {
  if (club.visibility !== "private")
    return refuse("forbidden", "Video rooms are for private clubs only for now.");
  if (profile.subscriptionTier !== "plus")
    return refuse("plus_required", "Hosting a video room is a Foxing Plus feature.");
  return personRefusal(profile);
}

/** Asked when a meeting is given a room; the same is asked again when the room opens. */
export async function assertMayHost(db: Db, userId: string, clubId: string): Promise<void> {
  const [club, profile] = await Promise.all([
    clubsRepo.getClubById(db, clubId),
    getProfileById(db, userId),
  ]);
  const refusal =
    club && profile ? hostRefusal(club, profile) : refuse("forbidden", "Not allowed.");
  if (refusal) throw refusals[refusal.code](refusal.message);
}

/**
 * Everything that keeps this person out now, the clock aside: what `refusalFor` says, for the host whether the club may still have a
 * room opened, and for anyone new to an open room whether it is full.
 */
async function refusalNow(db: Db, s: Seated, state: RoomState, now: Date) {
  const refusal = refusalFor(s, now);
  if (refusal || state === "ended") return refusal;
  if (state !== "open") {
    if (!s.isHost) return null;
    const hosting = hostRefusal(s.club, s.profile);
    if (hosting || state === "early") return hosting;
    const used = await db.$count(
      clubMeetings,
      and(
        eq(clubMeetings.clubId, s.club.id),
        gte(clubMeetings.roomOpenedAt, new Date(now.getTime() - MONTH_MS)),
      ),
    );
    return used < ROOMS_PER_MONTH
      ? null
      : refuse(
          "conflict",
          `A club can open ${ROOMS_PER_MONTH} video rooms in 30 days, and this one has.`,
        );
  }
  // Coming back (a closed tab, a second device) is the same person, not a second place.
  if (s.rsvp?.roomParticipantId) return null;
  const inRoom = await db.$count(
    clubMeetingRsvps,
    and(
      eq(clubMeetingRsvps.meetingId, s.meeting.id),
      isNotNull(clubMeetingRsvps.roomParticipantId),
      isNull(clubMeetingRsvps.roomRemovedAt),
    ),
  );
  return inRoom >= ROOM_MAX_PEOPLE
    ? refuse("conflict", `This call is full: a room holds ${ROOM_MAX_PEOPLE} people.`)
    : null;
}

/** The host's first join: the room is made at the video service. */
async function openRoom(db: Db, rooms: RoomClient, s: Seated, now: Date): Promise<Meeting> {
  await rooms.ensurePresets();
  const { roomId } = await rooms.createRoom(s.meeting.title);
  // Two tabs at once: the first to write wins, and the other's room is shut unused.
  const [opened] = await db
    .update(clubMeetings)
    .set({ roomId, roomOpenedAt: now, updatedAt: now })
    .where(and(eq(clubMeetings.id, s.meeting.id), isNull(clubMeetings.roomId)))
    .returning();
  if (opened) return opened;
  await rooms.closeRoom(roomId);
  return (await clubsRepo.getMeetingById(db, s.meeting.id)) as Meeting;
}

/**
 * Lets one person into the room and gives the token their browser joins with. The host's join opens the room; nobody else's does.
 * `rooms` is null when the video service's settings are missing, and then nobody comes in.
 */
export async function joinRoom(
  db: Db,
  rooms: RoomClient | null,
  actor: EventActor,
  meetingId: string,
  now: Date = new Date(),
): Promise<RoomJoin> {
  const s = await seated(db, actor.userId, meetingId);
  const state = clock(s.meeting, now);
  const refusal = await refusalNow(db, s, state, now);
  if (refusal) throw refusals[refusal.code](refusal.message);
  if (state === "ended") throw domainErrors.conflict("This call has ended.");
  if (state === "early")
    throw domainErrors.conflict("The room opens 15 minutes before the meeting.");
  if (state === "waiting_for_host" && !s.isHost)
    throw domainErrors.conflict("The host has not opened the room yet.");
  if (!rooms) throw roomsNotSetUp();

  const meeting = state === "open" ? s.meeting : await openRoom(db, rooms, s, now);
  const roomId = meeting.roomId as string;
  const expiresAt = new Date(roomHours(meeting).endsAt);
  const answer = (token: string): RoomJoin => ({
    token,
    host: s.isHost,
    kind: meeting.kind as MeetingKind,
    endsAt: expiresAt.getTime(),
  });

  if (s.rsvp?.roomParticipantId) {
    const { token } = await rooms.refreshToken(roomId, s.rsvp.roomParticipantId, expiresAt);
    return answer(token);
  }
  const added = await rooms.addParticipant(roomId, {
    userId: actor.userId,
    name: s.profile.displayName ?? s.profile.username,
    host: s.isHost,
    expiresAt,
  });
  // Coming in is an answer to the invitation too, for someone who had given none.
  await db
    .insert(clubMeetingRsvps)
    .values({ meetingId, userId: actor.userId, status: "going", createdAt: now, updatedAt: now })
    .onConflictDoNothing();
  // The place is taken in one statement: of two people at the last place, or one person's two tabs, only the first gets it.
  const [place] = await db
    .update(clubMeetingRsvps)
    .set({ roomParticipantId: added.participantId, updatedAt: now })
    .where(
      and(
        eq(clubMeetingRsvps.meetingId, meetingId),
        eq(clubMeetingRsvps.userId, actor.userId),
        isNull(clubMeetingRsvps.roomParticipantId),
        sql`(SELECT count(*) FROM club_meeting_rsvps r WHERE r.meeting_id = ${meetingId}
          AND r.room_participant_id IS NOT NULL AND r.room_removed_at IS NULL) < ${ROOM_MAX_PEOPLE}`,
      ),
    )
    .returning();
  if (place) return answer(added.token);
  await rooms.removeParticipant(roomId, added.participantId);
  return joinRoom(db, rooms, actor, meetingId, now);
}

async function hostOf(db: Db, userId: string, meetingId: string) {
  const s = await seated(db, userId, meetingId);
  if (!s.isHost) throw domainErrors.forbidden("Only the host can do that.");
  return s;
}

/** The host ends the call for everyone. */
export async function closeRoom(
  db: Db,
  rooms: RoomClient | null,
  actor: EventActor,
  meetingId: string,
  now: Date = new Date(),
): Promise<void> {
  const { meeting } = await hostOf(db, actor.userId, meetingId);
  if (!meeting.roomId || meeting.roomClosedAt) return;
  if (!rooms) throw roomsNotSetUp();
  await shutRoom(db, rooms, { id: meetingId, roomId: meeting.roomId }, now);
}

/** At the service first: a room it could not close is not marked closed, so the host's next try and the cron's sweep ask again. */
async function shutRoom(
  db: Db,
  rooms: RoomClient,
  meeting: Pick<Meeting, "id" | "roomId">,
  now: Date,
) {
  await rooms.closeRoom(meeting.roomId as string);
  await db
    .update(clubMeetings)
    .set({ roomClosedAt: now, updatedAt: now })
    .where(eq(clubMeetings.id, meeting.id));
}

/** The host puts one person out of this meeting's room; they are not let back into it. Kept first, so it holds if the service fails. */
export async function removeFromRoom(
  db: Db,
  rooms: RoomClient | null,
  actor: EventActor,
  meetingId: string,
  userId: string,
  now: Date = new Date(),
): Promise<void> {
  const { meeting } = await hostOf(db, actor.userId, meetingId);
  if (userId === actor.userId) throw domainErrors.validation("You cannot remove yourself.");
  const [row] = await db
    .update(clubMeetingRsvps)
    .set({ roomRemovedAt: now, updatedAt: now })
    .where(and(eq(clubMeetingRsvps.meetingId, meetingId), eq(clubMeetingRsvps.userId, userId)))
    .returning();
  if (!row) throw domainErrors.notFound("That person is not in this call.");
  if (!meeting.roomId || !row.roomParticipantId) return;
  if (!rooms) throw roomsNotSetUp();
  await rooms.removeParticipant(meeting.roomId, row.roomParticipantId);
}

/** The cron's sweep: every room whose time is up, or whose meeting was called off, is shut. The length cap holds when the host walks away. */
export async function closeEndedRooms(
  db: Db,
  rooms: RoomClient | null,
  now: Date = new Date(),
): Promise<{ closed: number } | { skipped: string }> {
  if (!rooms) return { skipped: "RealtimeKit is not set up" };
  const open = await db
    .select()
    .from(clubMeetings)
    .where(
      and(
        isNotNull(clubMeetings.roomId),
        isNull(clubMeetings.roomClosedAt),
        or(eq(clubMeetings.isCancelled, true), lte(clubMeetings.meetingDate, now)),
      ),
    )
    .orderBy(asc(clubMeetings.meetingDate))
    .limit(50);
  let closed = 0;
  for (const meeting of open) {
    if (!meeting.isCancelled && now.getTime() < roomHours(meeting).endsAt) continue;
    try {
      await shutRoom(db, rooms, meeting, now);
      closed++;
    } catch (err) {
      logEvent("room_close_failed", { id: meeting.id, error: err }, { level: "error" });
    }
  }
  return { closed };
}

/**
 * A report from inside a call, about one person in it: `targetId` is "<meeting id>:<their user id>". It goes to the admin's queue
 * alone (no `clubId`): the host already has Remove, and what a leader's queue does is take writing down.
 */
export async function reportInCall(
  db: Db,
  actor: EventActor,
  input: CreateReportInput,
): Promise<void> {
  const [meetingId, reportedUserId] = input.targetId.split(":");
  if (!meetingId || !reportedUserId) throw domainErrors.validation();
  const s = await seated(db, actor.userId, meetingId);
  if (reportedUserId === actor.userId) throw domainErrors.validation("You cannot report yourself.");
  const [other] = await db
    .select({ roomParticipantId: clubMeetingRsvps.roomParticipantId })
    .from(clubMeetingRsvps)
    .where(
      and(eq(clubMeetingRsvps.meetingId, meetingId), eq(clubMeetingRsvps.userId, reportedUserId)),
    );
  // Only what one person who came into the call says of another who did.
  if (!s.rsvp?.roomParticipantId || !other?.roomParticipantId)
    throw domainErrors.notFound("There is nothing here to report.");
  await safetyRepo.createReport(db, {
    ...input,
    reporterId: actor.userId,
    reportedUserId,
    reportedText: `In the video room of "${s.meeting.title}" (${s.club.name})`,
  });
}

/**
 * An admin upheld a report from a call: the person reported loses video everywhere on Foxing, and is put out of any room they are in.
 * Does nothing for a report of any other kind.
 */
export async function removeFromVideo(
  db: Db,
  rooms: RoomClient | null,
  reportId: string,
  now: Date = new Date(),
): Promise<void> {
  const [report] = await db
    .select({ targetType: reports.targetType, userId: reports.reportedUserId })
    .from(reports)
    .where(eq(reports.id, reportId));
  if (report?.targetType !== "video_call" || !report.userId) return;
  await db
    .update(profiles)
    .set({ videoRemovedAt: now, updatedAt: now })
    .where(and(eq(profiles.id, report.userId), isNull(profiles.videoRemovedAt)));
  if (!rooms) return;
  const places = await db
    .select({ roomId: clubMeetings.roomId, participantId: clubMeetingRsvps.roomParticipantId })
    .from(clubMeetingRsvps)
    .innerJoin(clubMeetings, eq(clubMeetings.id, clubMeetingRsvps.meetingId))
    .where(
      and(
        eq(clubMeetingRsvps.userId, report.userId),
        isNotNull(clubMeetingRsvps.roomParticipantId),
        isNotNull(clubMeetings.roomId),
        isNull(clubMeetings.roomClosedAt),
      ),
    );
  for (const p of places)
    await rooms.removeParticipant(p.roomId as string, p.participantId as string);
}
