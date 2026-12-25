// A read's polls and meetings with the viewer's own answers.
import type * as W from "@foxing/types";
import { personName } from "@foxing/types";
import { inList, type Db } from "../db";
import { isBookClub } from "../domain/book-clubs";
import { meetingMoney } from "../domain/club-money";
import { resultOf, talliesOf } from "../domain/poll-result";
import { readGate, readGates } from "../domain/read-gate";
import * as clubsRepo from "../repositories/clubs";
import * as profilesRepo from "../repositories/profiles";
import { listBlockedIds } from "../repositories/safety";
import { bookChapters, clubMeetingRsvps, clubs, clubThreads } from "../schema";
import { bookRefs, ms } from "./wire";

/**
 * A read's polls with their tallies and the viewer's own vote. Who voted for what is never sent. A poll past its closing time
 * reads as closed at once; its result waits for the close itself, which also starts the winning book.
 */
export async function readPolls(
  db: Db,
  polls: clubsRepo.ClubPoll[],
  viewerId: string | null,
  nowMs = Date.now(),
) {
  const refs = await bookRefs(
    db,
    polls.flatMap((p) => (p.options ?? []).map((o) => o.bookId ?? null)),
  );
  const ids = polls.map((p) => p.id);
  const [votes, started] = await Promise.all([
    clubsRepo.listVotes(db, ...ids),
    // The read each poll's winner started.
    db
      .select({
        pollId: clubs.fromPollId,
        id: clubs.id,
        slug: clubs.slug,
        title: clubs.name,
        publishedAt: clubs.publishedAt,
      })
      .from(clubs)
      .where(inList(clubs.fromPollId, ids)),
  ]);
  // Members hear of a read once it is published; until then it is its leaders' draft.
  const leads =
    started.some((r) => !r.publishedAt) && !!(await readGate(db, viewerId, polls[0].clubId))?.leads;
  return polls.map((poll): W.ClubPollItem => {
    const ballots = votes.filter((v) => v.pollId === poll.id);
    const read = poll.isClosed
      ? started.find((r) => r.pollId === poll.id && (r.publishedAt || leads))
      : undefined;
    const ranks = ballots.map((b) => b.ranks);
    const result = poll.isClosed ? resultOf(poll, ranks) : null;
    return {
      id: poll.id,
      title: poll.title,
      description: poll.description,
      pollType: poll.pollType as W.ClubPollItem["pollType"],
      maxChoices: poll.maxChoices,
      options: (poll.options ?? []).map((o) => {
        const book = o.bookId ? refs.get(o.bookId) : undefined;
        return book
          ? { ...o, book: { slug: book.slug, author: book.author, coverUrl: book.coverUrl } }
          : o;
      }),
      closesAt: ms(poll.closesAt),
      isClosed: poll.isClosed || (poll.closesAt?.getTime() ?? Infinity) <= nowMs,
      createdBy: poll.createdBy,
      tallies: result?.finalCounts ?? talliesOf(poll, ranks),
      voteCount: ballots.length,
      myVote: viewerId ? (ballots.find((b) => b.userId === viewerId)?.ranks ?? null) : null,
      result: result && {
        winnerId: result.winnerId,
        isTie: result.isTie,
        rounds: result.rounds,
      },
      started: read ? { id: read.id, slug: read.slug, title: read.title } : null,
    };
  });
}

/** A read's meetings: who answered what, the viewer's own answer, and whether the viewer may change each. */
export async function readMeetings(
  db: Db,
  meetings: clubsRepo.ClubMeeting[],
  viewerId: string | null,
): Promise<W.ClubMeetingItem[]> {
  if (meetings.length === 0) return [];
  const ids = meetings.map((m) => m.id);
  const club = await clubsRepo.getClubById(db, meetings[0].clubId);
  const { clubId } = meetings[0];
  const readIds = meetings.flatMap((m) => m.readId ?? []);
  const [gates, answers, threads, chapters, reads, blocked] = await Promise.all([
    // Who leads the read a meeting discusses drafts its questions; in a book club that read is not the club itself.
    readGates(db, viewerId, [...new Set([clubId, ...readIds])]),
    db
      .select()
      .from(clubMeetingRsvps)
      .where(inList(clubMeetingRsvps.meetingId, ids))
      .orderBy(clubMeetingRsvps.updatedAt),
    db
      .select({ id: clubThreads.id, meetingId: clubThreads.meetingId })
      .from(clubThreads)
      .where(inList(clubThreads.meetingId, ids)),
    db
      .select({ id: bookChapters.id, title: bookChapters.title })
      .from(bookChapters)
      .where(
        inList(
          bookChapters.id,
          meetings.flatMap((m) => [m.fromChapterId, m.toChapterId]).filter((id) => id !== null),
        ),
      ),
    db
      .select({ id: clubs.id, title: clubs.name, bookId: clubs.currentBookId })
      .from(clubs)
      .where(inList(clubs.id, readIds)),
    viewerId ? listBlockedIds(db, viewerId) : [],
  ]);
  const names = await profilesRepo.getProfileSummaries(db, [
    ...answers.map((r) => r.userId),
    ...meetings.flatMap((m) => m.hostId ?? []),
  ]);
  const nameOf = (id: string) => personName(names.get(id));
  const leads = !!gates.get(clubId)?.leads;
  // As in the read's list of people (views/seats.ts): someone the viewer blocked is counted and not named, except to a leader.
  const hidden = new Set(leads ? [] : blocked);
  const titleOf = (rows: { id: string; title: string }[], id: string | null) =>
    rows.find((r) => r.id === id)?.title;
  const money = await meetingMoney(db, meetings, viewerId);

  return meetings.map((m): W.ClubMeetingItem => {
    const rsvps = answers.filter((r) => r.meetingId === m.id);
    const counts: Record<W.RsvpStatus, number> = {
      going: 0,
      maybe: 0,
      not_going: 0,
      waitlisted: 0,
    };
    for (const r of rsvps) if (r.status in counts) counts[r.status as W.RsvpStatus]++;
    const mine = viewerId ? rsvps.find((r) => r.userId === viewerId) : undefined;
    const canCallOff =
      !!viewerId && (leads || (m.createdBy === viewerId && !!club && isBookClub(club)));
    const canChange = canCallOff || (!!viewerId && m.hostId === viewerId);
    const people = (status: W.RsvpStatus): W.MeetingPerson[] =>
      rsvps
        .filter((r) => r.status === status && !hidden.has(r.userId))
        .map((r) => ({
          id: r.userId,
          name: nameOf(r.userId),
          bringing: r.bringing,
          ...(canChange && { attended: r.attended }),
        }));
    const [from, to, readTitle] = [
      titleOf(chapters, m.fromChapterId),
      titleOf(chapters, m.toChapterId),
      titleOf(reads, m.readId),
    ];
    return {
      id: m.id,
      title: m.title,
      description: m.description,
      meetingDate: m.meetingDate.getTime(),
      endDate: ms(m.endDate),
      meetingType: m.meetingType,
      kind: m.kind as W.MeetingKind,
      videoRoom: m.videoRoom,
      locationName: m.locationName,
      locationAddress: m.locationAddress,
      locationUrl: m.locationUrl,
      isCancelled: m.isCancelled,
      revision: m.revision,
      repeat: m.seriesId ? (m.recurrenceRule as W.MeetingRepeat) : null,
      rsvpLimit: m.rsvpLimit,
      host: m.hostId ? { id: m.hostId, name: nameOf(m.hostId) } : null,
      discusses:
        m.readId && m.fromChapterId && m.toChapterId && from && to && readTitle
          ? {
              readId: m.readId,
              readTitle,
              bookId: reads.find((r) => r.id === m.readId)?.bookId ?? null,
              canDraft: !!gates.get(m.readId)?.leads,
              fromChapterId: m.fromChapterId,
              toChapterId: m.toChapterId,
              from,
              to,
            }
          : null,
      rsvps: counts,
      myRsvp: mine && mine.status in counts ? (mine.status as W.RsvpStatus) : null,
      myBringing: mine?.bringing ?? null,
      going: people("going"),
      maybe: people("maybe"),
      waiting: people("waitlisted"),
      threadId: threads.find((t) => t.meetingId === m.id)?.id ?? null,
      canChange,
      canCallOff,
      money: money.get(m.id) ?? null,
    };
  });
}
