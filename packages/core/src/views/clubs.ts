// A read's polls and meetings with the viewer's own answers.
import type * as W from "@foxing/types";
import { inArray } from "drizzle-orm";
import type { Db } from "../db";
import { isBookClub } from "../domain/book-clubs";
import { readStartedBy } from "../domain/club-polls-meetings";
import { meetingMoney } from "../domain/club-money";
import { resultOf, talliesOf } from "../domain/poll-result";
import { readGate } from "../domain/read-gate";
import * as clubsRepo from "../repositories/clubs";
import * as profilesRepo from "../repositories/profiles";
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

/** A read's meetings: who answered what, the viewer's own answer, and whether the viewer may change each. */
export async function readMeetings(
  db: Db,
  meetings: clubsRepo.ClubMeeting[],
  viewerId: string | null,
): Promise<W.ClubMeetingItem[]> {
  if (meetings.length === 0) return [];
  const ids = meetings.map((m) => m.id);
  const club = await clubsRepo.getClubById(db, meetings[0].clubId);
  const [gate, answers, threads, chapters, reads] = await Promise.all([
    viewerId ? readGate(db, viewerId, meetings[0].clubId) : null,
    db
      .select()
      .from(clubMeetingRsvps)
      .where(inArray(clubMeetingRsvps.meetingId, ids))
      .orderBy(clubMeetingRsvps.updatedAt),
    db
      .select({ id: clubThreads.id, meetingId: clubThreads.meetingId })
      .from(clubThreads)
      .where(inArray(clubThreads.meetingId, ids)),
    db
      .select({ id: bookChapters.id, title: bookChapters.title })
      .from(bookChapters)
      .where(
        inArray(
          bookChapters.id,
          meetings.flatMap((m) => [m.fromChapterId, m.toChapterId]).filter((id) => id !== null),
        ),
      ),
    db
      .select({ id: clubs.id, title: clubs.name, bookId: clubs.currentBookId })
      .from(clubs)
      .where(
        inArray(
          clubs.id,
          meetings.map((m) => m.readId).filter((id) => id !== null),
        ),
      ),
  ]);
  const names = await profilesRepo.getProfileSummaries(db, [
    ...answers.map((r) => r.userId),
    ...meetings.flatMap((m) => m.hostId ?? []),
  ]);
  const nameOf = (id: string) =>
    names.get(id)?.displayName ?? names.get(id)?.username ?? "A reader";
  // Who leads the read a meeting discusses drafts its questions; in a book club that read is not the club itself.
  const leadsRead = new Map<string, boolean>();
  for (const read of reads)
    leadsRead.set(
      read.id,
      read.id === meetings[0].clubId
        ? !!gate?.leads
        : !!viewerId && !!(await readGate(db, viewerId, read.id))?.leads,
    );
  const titleOf = (rows: { id: string; title: string }[], id: string | null) =>
    rows.find((r) => r.id === id)?.title;

  return Promise.all(
    meetings.map(async (m): Promise<W.ClubMeetingItem> => {
      const rsvps = answers.filter((r) => r.meetingId === m.id);
      const counts: Record<W.RsvpStatus, number> = {
        going: 0,
        maybe: 0,
        not_going: 0,
        waitlisted: 0,
      };
      for (const r of rsvps) if (r.status in counts) counts[r.status as W.RsvpStatus]++;
      const mine = viewerId ? rsvps.find((r) => r.userId === viewerId) : undefined;
      const canChange =
        !!viewerId &&
        (!!gate?.leads ||
          m.hostId === viewerId ||
          (m.createdBy === viewerId && !!club && isBookClub(club)));
      const people = (status: W.RsvpStatus): W.MeetingPerson[] =>
        rsvps
          .filter((r) => r.status === status)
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
                canDraft: leadsRead.get(m.readId) ?? false,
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
        money: await meetingMoney(db, m, viewerId),
      };
    }),
  );
}
