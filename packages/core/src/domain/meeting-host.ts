// Hosting that takes turns. A meeting with no host yet is anyone's to take ("I'll host"); the people who may change the meeting
// give the turn to any member, and that member is told. Whose turn it is comes from views/meeting-prep.ts (nextHost).
import { emit, type EventActor } from "../events";
import type { Db } from "../db";
import * as clubsRepo from "../repositories/clubs";
import { mayEnd, requireClub, seatIn } from "./club-guards";
import { domainErrors } from "./errors";
import { isActiveMember } from "./membership";

export async function setHost(
  db: Db,
  actor: EventActor,
  meetingId: string,
  /** Left out: the person asking takes the turn. */
  userId = actor.userId,
): Promise<clubsRepo.ClubMeeting> {
  const meeting = await clubsRepo.getMeetingById(db, meetingId);
  if (!meeting) throw domainErrors.notFound("Meeting not found.");
  if (meeting.isCancelled) throw domainErrors.conflict("This meeting was called off.");
  const takes = userId === actor.userId && !meeting.hostId;
  // Taking an open turn needs only a place in the club; anything else is a change to the meeting, by its host or whoever may end it.
  if (takes || meeting.hostId === actor.userId)
    await seatIn(db, actor.userId, meeting.clubId, "post");
  else await mayEnd(db, actor.userId, meeting.clubId, meeting.createdBy);
  if (!isActiveMember((await clubsRepo.getMembership(db, meeting.clubId, userId))?.status))
    throw domainErrors.validation("The host has to be a member.");
  if (meeting.hostId === userId) return meeting;

  const changed = await clubsRepo.updateMeeting(db, meetingId, { hostId: userId });
  await tellHost(db, actor, await requireClub(db, meeting.clubId), changed);
  return changed;
}

/** Tells a person that someone else has given them a meeting to host. */
export async function tellHost(
  db: Db,
  actor: EventActor,
  club: clubsRepo.Club,
  meeting: clubsRepo.ClubMeeting,
) {
  if (!meeting.hostId || meeting.hostId === actor.userId) return;
  await emit(db, "club.meeting.created", actor, {
    recipientIds: [meeting.hostId],
    clubId: club.id,
    clubName: club.name,
    meetingTitle: meeting.title,
    meetingId: meeting.id,
    news: "It is your turn to host",
  });
}
