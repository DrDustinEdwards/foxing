// A read's polls and meetings, by the gate (a seat reads them and votes or answers; the people leading make, close and call off).
// A book club is its members' own: any of them starts a poll or a meeting, and ends the one they started.
// Each write commits to D1, emits, and returns what to tell the read's open screens.
import type { ReadLiveMessage } from "@foxing/types";
import { emit, type EventActor } from "../events";
import type { Db } from "../db";
import * as clubsRepo from "../repositories/clubs";
import { isBookClub } from "./book-clubs";
import { requireClub } from "./club-guards";
import { domainErrors } from "./errors";
import { readGate } from "./read-gate";
import { assertAllowed } from "./word-filter";
import { computePollResult, firstPreferenceTallies } from "./poll-result";

/** Ending a poll or a meeting: the leaders, and in a book club the member who started it. */
async function mayEnd(db: Db, userId: string, readId: string, startedBy: string) {
  const own = startedBy === userId && isBookClub(await requireClub(db, readId));
  await seatIn(db, userId, readId, own ? "post" : "leads");
}

type Tally = Extract<ReadLiveMessage, { t: "tally" }>;

/** The gate's answer for this person in this read. Without a seat the read's polls and meetings are not there at all. */
async function seatIn(db: Db, userId: string, readId: string, need: "post" | "leads") {
  const gate = await readGate(db, userId, readId);
  if (!gate?.talk) throw domainErrors.notFound("Read not found.");
  if (!gate[need])
    throw domainErrors.forbidden(
      need === "leads" ? "Only the read's leaders can do that." : "You cannot write in this read.",
    );
}

export async function createPoll(
  db: Db,
  actor: EventActor,
  readId: string,
  input: clubsRepo.NewClubPoll,
): Promise<clubsRepo.ClubPoll> {
  const read = await requireClub(db, readId);
  // In a book club any member starts one; in a read, its leaders.
  await seatIn(db, actor.userId, readId, isBookClub(read) ? "post" : "leads");
  assertAllowed(input.title, input.description, ...input.options.map((o) => o.label));
  const poll = await clubsRepo.createPoll(db, readId, actor.userId, input);
  await emit(db, "club.poll.created", actor, {
    recipientIds: await clubsRepo.listActiveMemberIds(db, readId, actor.userId),
    clubId: readId,
    clubName: read.name,
    pollTitle: poll.title,
    pollId: poll.id,
  });
  return poll;
}

export async function votePoll(
  db: Db,
  actor: EventActor,
  pollId: string,
  ranks: string[],
): Promise<{ readId: string; live: Tally }> {
  const poll = await clubsRepo.getPollById(db, pollId);
  if (!poll) throw domainErrors.notFound("Poll not found.");
  await seatIn(db, actor.userId, poll.clubId, "post");
  if (poll.isClosed || (poll.closesAt?.getTime() ?? Infinity) <= Date.now())
    throw domainErrors.conflict("This poll is closed.");

  const optionIds = (poll.options ?? []).map((o) => o.id);
  if (ranks.length === 0 || ranks.some((id) => !optionIds.includes(id)))
    throw domainErrors.validation("Ballot references an unknown option.");
  if (poll.pollType === "single" && ranks.length !== 1)
    throw domainErrors.validation("This poll takes a single choice.");
  if (new Set(ranks).size !== ranks.length)
    throw domainErrors.validation("A ballot cannot rank the same option twice.");

  await clubsRepo.upsertVote(db, pollId, actor.userId, ranks);
  const votes = await clubsRepo.listVotes(db, pollId);
  const tallies = firstPreferenceTallies(
    optionIds,
    votes.map((v) => v.ranks),
  );
  return { readId: poll.clubId, live: { t: "tally", pollId, tallies } };
}

export async function closePoll(db: Db, actor: EventActor, pollId: string): Promise<PollClosed> {
  const poll = await clubsRepo.getPollById(db, pollId);
  if (!poll) throw domainErrors.notFound("Poll not found.");
  await mayEnd(db, actor.userId, poll.clubId, poll.createdBy);
  const closed = await finishPoll(db, poll, actor.userId);
  if (!closed) throw domainErrors.conflict("This poll is already closed.");
  return closed;
}

type PollClosed = { readId: string; result: ReturnType<typeof computePollResult>; live: Tally };

/**
 * Closes a poll and tells its group the result: the leader's button and the poll's own closing time both end here. Null when it
 * was closed already, so two closings at once tell the group once. `closedBy` pressed the button and is not told.
 */
export async function finishPoll(
  db: Db,
  poll: clubsRepo.ClubPoll,
  closedBy?: string,
): Promise<PollClosed | null> {
  if (!(await clubsRepo.closePoll(db, poll.id))) return null;
  const votes = await clubsRepo.listVotes(db, poll.id);
  const result = computePollResult(
    poll.pollType === "irv" ? "irv" : "single",
    (poll.options ?? []).map((o) => o.id),
    votes.map((v) => v.ranks),
  );
  await emit(
    db,
    "club.poll.closed",
    { userId: closedBy ?? poll.createdBy },
    {
      recipientIds: await clubsRepo.listActiveMemberIds(db, poll.clubId, closedBy),
      clubId: poll.clubId,
      pollId: poll.id,
      pollTitle: poll.title,
      // Level at the top is a tie, whichever option is listed first.
      winner: (poll.options ?? []).find((o) => o.id === result.winnerId)?.label ?? null,
      isTie: result.isTie,
      result,
    },
  );
  return {
    readId: poll.clubId,
    result,
    live: { t: "tally", pollId: poll.id, tallies: result.finalCounts, closed: true },
  };
}

export async function createMeeting(
  db: Db,
  actor: EventActor,
  readId: string,
  input: Parameters<typeof clubsRepo.createMeeting>[3],
): Promise<clubsRepo.ClubMeeting> {
  const read = await requireClub(db, readId);
  // In a book club any member starts one; in a read, its leaders.
  await seatIn(db, actor.userId, readId, isBookClub(read) ? "post" : "leads");
  assertAllowed(input.title, input.description, input.locationName, input.locationAddress);
  const meeting = await clubsRepo.createMeeting(db, readId, actor.userId, input);
  await emit(db, "club.meeting.created", actor, {
    recipientIds: await clubsRepo.listActiveMemberIds(db, readId, actor.userId),
    clubId: readId,
    clubName: read.name,
    meetingTitle: meeting.title,
    meetingId: meeting.id,
  });
  return meeting;
}

export async function cancelMeeting(
  db: Db,
  actor: EventActor,
  meetingId: string,
): Promise<clubsRepo.ClubMeeting> {
  const meeting = await clubsRepo.getMeetingById(db, meetingId);
  if (!meeting) throw domainErrors.notFound("Meeting not found.");
  await mayEnd(db, actor.userId, meeting.clubId, meeting.createdBy);
  return (await clubsRepo.cancelMeeting(db, meetingId)) as clubsRepo.ClubMeeting;
}

export async function rsvpMeeting(
  db: Db,
  actor: EventActor,
  meetingId: string,
  status: string,
): Promise<void> {
  const meeting = await clubsRepo.getMeetingById(db, meetingId);
  if (!meeting) throw domainErrors.notFound("Meeting not found.");
  await seatIn(db, actor.userId, meeting.clubId, "post");
  await clubsRepo.upsertRsvp(db, meetingId, actor.userId, status);
}
