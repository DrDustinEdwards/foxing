// A read's polls and meetings with the viewer's own answers.
import type * as W from "@foxing/types";
import type { Db } from "../db";
import { readStartedBy } from "../domain/club-polls-meetings";
import { meetingMoney } from "../domain/club-money";
import { resultOf, talliesOf } from "../domain/poll-result";
import * as clubsRepo from "../repositories/clubs";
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
  return Promise.all(
    polls.map(async (poll): Promise<W.ClubPollItem> => {
      const ballots = (await clubsRepo.listVotes(db, poll.id)).map((v) => ({
        userId: v.userId,
        ranks: v.ranks,
      }));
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
        started: poll.isClosed ? await readStartedBy(db, poll.id) : null,
      };
    }),
  );
}

/** A read's meetings with their RSVP counts and the viewer's own answer. */
export function readMeetings(db: Db, meetings: clubsRepo.ClubMeeting[], viewerId: string | null) {
  return Promise.all(
    meetings.map(async (m): Promise<W.ClubMeetingItem> => {
      const rsvps = await clubsRepo.listRsvps(db, m.id);
      const counts: Record<W.RsvpStatus, number> = { going: 0, maybe: 0, not_going: 0 };
      for (const r of rsvps) if (r.status in counts) counts[r.status as W.RsvpStatus]++;
      const mine = viewerId ? rsvps.find((r) => r.userId === viewerId) : undefined;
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
        locationUrl: m.locationUrl,
        isCancelled: m.isCancelled,
        rsvps: counts,
        myRsvp: (mine?.status as W.RsvpStatus | undefined) ?? null,
        money: await meetingMoney(db, m, viewerId),
      };
    }),
  );
}
