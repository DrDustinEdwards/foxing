// A read's polls and meetings with the viewer's own answers.
import type * as W from "@foxing/types";
import type { Db } from "../db";
import { meetingMoney } from "../domain/club-money";
import { firstPreferenceTallies } from "../domain/poll-result";
import * as clubsRepo from "../repositories/clubs";
import { ms } from "./wire";

/** A read's polls with their first-choice tallies and the viewer's own vote. */
export function readPolls(db: Db, polls: clubsRepo.ClubPoll[], viewerId: string | null) {
  return Promise.all(
    polls.map(async (poll): Promise<W.ClubPollItem> => {
      const votes = await clubsRepo.listVotes(db, poll.id);
      return {
        id: poll.id,
        title: poll.title,
        description: poll.description,
        pollType: poll.pollType as W.ClubPollItem["pollType"],
        options: poll.options ?? [],
        closesAt: ms(poll.closesAt),
        isClosed: poll.isClosed,
        createdBy: poll.createdBy,
        tallies: firstPreferenceTallies(
          (poll.options ?? []).map((o) => o.id),
          votes.map((v) => v.ranks),
        ),
        voteCount: votes.length,
        myVote: viewerId ? (votes.find((v) => v.userId === viewerId)?.ranks ?? null) : null,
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
        locationName: m.locationName,
        locationUrl: m.locationUrl,
        isCancelled: m.isCancelled,
        rsvps: counts,
        myRsvp: (mine?.status as W.RsvpStatus | undefined) ?? null,
        money: await meetingMoney(db, m, viewerId, rsvps),
      };
    }),
  );
}
