// A read's polls and meetings, by the gate (a seat reads them and votes or answers; the people leading make, close and call off).
// A book club is its members' own: any of them starts a poll or a meeting, and ends the one they started.
// Each write commits to D1, emits, and returns what to tell the read's open screens.
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { ReadLiveMessage } from "@foxing/types";
import { eq, inArray } from "drizzle-orm";
import { emit, type EventActor } from "../events";
import type { Db } from "../db";
import * as clubsRepo from "../repositories/clubs";
import { books, clubs } from "../schema";
import { clubLets, isBookClub, startClubRead } from "./book-clubs";
import { requireClub, type SeatBilling } from "./club-guards";
import { requireFreeRsvp } from "./club-money";
import { DomainError, domainErrors } from "./errors";
import { readGate } from "./read-gate";
import { assertMayHost } from "./video-rooms";
import { assertAllowed } from "./word-filter";
import { type PollResult, resultOf, talliesOf } from "./poll-result";

/** Ending a poll or a meeting: the leaders, and in a book club the member who started it. */
async function mayEnd(db: Db, userId: string, readId: string, startedBy: string) {
  const own = startedBy === userId && isBookClub(await requireClub(db, readId));
  await seatIn(db, userId, readId, own ? "post" : "leads");
}

type Tally = Extract<ReadLiveMessage, { t: "tally" }>;

/** A read the winner of a poll starts is free, so nobody's payouts are asked about. */
const NO_PAYOUTS = { payoutsEnabled: async () => false };

async function bookTitles(db: Db, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: books.id, title: books.title })
    .from(books)
    .where(inArray(books.id, ids));
  return new Map(rows.map((r) => [r.id, r.title]));
}

/** The read a poll's winner started, if it has. */
export async function readStartedBy(db: Db, pollId: string) {
  const [read] = await db
    .select({ slug: clubs.slug, title: clubs.name })
    .from(clubs)
    .where(eq(clubs.fromPollId, pollId))
    .limit(1);
  return read ?? null;
}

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
  // In a book club any member starts one, unless its leader keeps that to the leaders; in a read, its leaders.
  await seatIn(db, actor.userId, readId, clubLets(read, "poll") ? "post" : "leads");
  assertAllowed(input.title, input.description, ...input.options.map((o) => o.label));
  if (input.closesAt && input.closesAt <= Date.now())
    throw domainErrors.validation("Choose a closing time that has not passed.");
  if (input.maxChoices && input.maxChoices >= input.options.length)
    throw domainErrors.validation("Let a ballot choose fewer options than there are.");
  // A book choice is one of Foxing's books, under its own title, once.
  const bookIds = input.options.flatMap((o) => o.bookId ?? []);
  if (new Set(bookIds).size !== bookIds.length)
    throw domainErrors.validation("Each book can be a choice once.");
  const titles = await bookTitles(db, bookIds);
  if (titles.size !== bookIds.length) throw domainErrors.notFound("Book not found.");
  const options = input.options.map((o) =>
    o.bookId ? { ...o, label: titles.get(o.bookId) ?? o.label } : o,
  );
  const poll = await clubsRepo.createPoll(db, readId, actor.userId, { ...input, options });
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
  if (poll.pollType === "single" && ranks.length > (poll.maxChoices ?? 1))
    throw domainErrors.validation(
      poll.maxChoices
        ? `This poll takes up to ${poll.maxChoices} choices.`
        : "This poll takes a single choice.",
    );
  if (new Set(ranks).size !== ranks.length)
    throw domainErrors.validation("A ballot cannot rank the same option twice.");

  await clubsRepo.upsertVote(db, pollId, actor.userId, ranks);
  const votes = await clubsRepo.listVotes(db, pollId);
  const tallies = talliesOf(
    poll,
    votes.map((v) => v.ranks),
  );
  return { readId: poll.clubId, live: { t: "tally", pollId, tallies } };
}

export async function closePoll(
  db: Db,
  actor: EventActor,
  pollId: string,
): Promise<{ readId: string; result: PollResult; live: Tally }> {
  const poll = await clubsRepo.getPollById(db, pollId);
  if (!poll) throw domainErrors.notFound("Poll not found.");
  await mayEnd(db, actor.userId, poll.clubId, poll.createdBy);
  if (poll.isClosed) throw domainErrors.conflict("This poll is already closed.");

  const votes = await clubsRepo.listVotes(db, pollId);
  const result = resultOf(
    poll,
    votes.map((v) => v.ranks),
  );
  await clubsRepo.closePoll(db, pollId);
  await emit(db, "club.poll.closed", actor, {
    recipientIds: await clubsRepo.listActiveMemberIds(db, poll.clubId, actor.userId),
    clubId: poll.clubId,
    pollId,
    pollTitle: poll.title,
    result,
  });
  await startWinner(db, poll, result);
  return {
    readId: poll.clubId,
    result,
    live: { t: "tally", pollId, tallies: result.finalCounts, closed: true },
  };
}

/**
 * The winner starts the book. When a book club's poll closes on one clear winner that is a book, the club begins reading it, as
 * "Pick our next book" would: a read led by the club's leader, every member seated. A tie, a poll in a read, or a winner that
 * is not a book starts nothing, and neither does a second call. If the start is refused (the leader already leads as many reads as
 * one person may), the poll stays closed and its page offers "Start this book" to the club's leaders instead.
 */
export async function startWinner(
  db: Db,
  poll: clubsRepo.ClubPoll,
  result: PollResult,
  opts: { bucket?: R2Bucket; now?: Date } = {},
): Promise<void> {
  const bookId = (poll.options ?? []).find((o) => o.id === result.winnerId)?.bookId;
  if (!bookId || result.isTie) return;
  const club = await requireClub(db, poll.clubId);
  if (!isBookClub(club) || (await readStartedBy(db, poll.id))) return;
  try {
    await startClubRead(
      db,
      { userId: club.creatorId },
      club.id,
      { bookId, fromPollId: poll.id },
      { ...opts, billing: NO_PAYOUTS },
    );
  } catch (err) {
    if (!(err instanceof DomainError)) throw err;
    logEvent("poll_winner_not_started", { poll_id: poll.id, error: err }, { level: "warn" });
  }
}

export async function createMeeting(
  db: Db,
  actor: EventActor,
  readId: string,
  input: Parameters<typeof clubsRepo.createMeeting>[3],
): Promise<clubsRepo.ClubMeeting> {
  const read = await requireClub(db, readId);
  // In a book club any member starts one, unless its leader keeps that to the leaders; in a read, its leaders. A video room needs
  // its host to lead either way.
  const anyMember = clubLets(read, "schedule") && !input.videoRoom;
  await seatIn(db, actor.userId, readId, anyMember ? "post" : "leads");
  if (input.videoRoom) await assertMayHost(db, actor.userId, readId);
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
  billing: SeatBilling,
): Promise<clubsRepo.ClubMeeting> {
  const meeting = await clubsRepo.getMeetingById(db, meetingId);
  if (!meeting) throw domainErrors.notFound("Meeting not found.");
  await mayEnd(db, actor.userId, meeting.clubId, meeting.createdBy);
  // Called off first, so nothing more is sold for it; then every ticket and share goes back. Asking again finishes what failed.
  const canceled = (await clubsRepo.cancelMeeting(db, meetingId)) as clubsRepo.ClubMeeting;
  await billing.closeMeetingBilling(meetingId);
  return canceled;
}

export async function rsvpMeeting(
  db: Db,
  actor: EventActor,
  meetingId: string,
  status: string,
  billing: SeatBilling,
): Promise<void> {
  const meeting = await clubsRepo.getMeetingById(db, meetingId);
  if (!meeting) throw domainErrors.notFound("Meeting not found.");
  await seatIn(db, actor.userId, meeting.clubId, "post");
  await requireFreeRsvp(db, meeting, actor.userId, status);
  if (status === "not_going") await billing.refundTicket(meetingId, actor.userId);
  await clubsRepo.upsertRsvp(db, meetingId, actor.userId, status);
}
