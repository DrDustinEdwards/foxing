// A meeting's own page, which prepares itself: what the members shared on the chapters it discusses, through the same gate as a
// chapter's page, so each person sees only as far as they have read; how many are ready; and whose turn it is to host.
import { personName } from "@foxing/types";
import type * as W from "@foxing/types";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "../db";
import { isBookClub } from "../domain/book-clubs";
import { isActiveMember, SEATED } from "../domain/membership";
import { chapterNotes } from "../domain/note-lists";
import { readGate } from "../domain/read-gate";
import * as readTalk from "../domain/read-talk";
import * as clubsRepo from "../repositories/clubs";
import { getProfileSummaries } from "../repositories/profiles";
import { clubMeetings, clubMembers } from "../schema";
import { readMeetings } from "./clubs";
import { talkCounts } from "./read-progress";
import { readChapterItems } from "./reads";

type Club = clubsRepo.Club;

/**
 * Whose turn it is to host: of the club's members, the one who has hosted the fewest of its meetings; between equals the one whose
 * last turn is longest ago, and then the one longest in the club. Meetings called off are nobody's turn.
 */
async function nextHost(db: Db, clubId: string): Promise<W.NextHost | null> {
  const [members, hosted] = await Promise.all([
    db
      .select({ userId: clubMembers.userId, joinedAt: clubMembers.joinedAt })
      .from(clubMembers)
      .where(and(eq(clubMembers.clubId, clubId), inArray(clubMembers.status, SEATED))),
    db
      .select({ hostId: clubMeetings.hostId, at: clubMeetings.meetingDate })
      .from(clubMeetings)
      .where(
        and(
          eq(clubMeetings.clubId, clubId),
          eq(clubMeetings.isCancelled, false),
          isNotNull(clubMeetings.hostId),
        ),
      ),
  ]);
  if (members.length < 2) return null;
  const turns = (userId: string) => hosted.filter((m) => m.hostId === userId);
  const last = (userId: string) => Math.max(0, ...turns(userId).map((m) => m.at.getTime()));
  const [next] = [...members].sort(
    (a, b) =>
      turns(a.userId).length - turns(b.userId).length ||
      last(a.userId) - last(b.userId) ||
      (a.joinedAt?.getTime() ?? 0) - (b.joinedAt?.getTime() ?? 0),
  );
  const person = (await getProfileSummaries(db, [next.userId])).get(next.userId);
  return {
    id: next.userId,
    name: personName(person),
    hosted: turns(next.userId).length,
  };
}

/** The chapters the meeting discusses in a read the viewer has a seat in, each as the gate shows it to them. */
async function discussed(db: Db, viewerId: string, read: Club, fromId: string, toId: string) {
  const [seat, gate] = await Promise.all([
    clubsRepo.getMembership(db, read.id, viewerId),
    readGate(db, viewerId, read.id),
  ]);
  if (!seat || !gate?.seat) return null;
  const [all, written] = await Promise.all([
    readChapterItems(db, read, seat, gate),
    talkCounts(db, read.id),
  ]);
  const [from, to] = [fromId, toId].map((id) => all.findIndex((c) => c.chapterId === id));
  if (from < 0 || to < from) return null;
  const chapters = await Promise.all(
    all.slice(from, to + 1).map(async (chapter): Promise<W.MeetingPrepChapter> => {
      // A chapter nobody has written on is not asked about: a meeting may discuss a whole book.
      const quiet = !written.has(chapter.chapterId);
      const [notes, thread] = await Promise.all([
        quiet ? null : chapterNotes(db, viewerId, gate, chapter.chapterId),
        quiet || !chapter.gate.group
          ? null
          : readTalk.chapterThread(db, read.id, chapter.chapterId),
      ]);
      const talk = thread && (await readTalk.threadPage(db, viewerId, thread.id));
      return {
        chapter,
        leaderNotes: notes ? notes.leader : chapter.gate.guidance ? [] : null,
        groupNotes: notes?.group?.notes ?? (chapter.gate.group ? [] : null),
        moreNotes: !!notes?.group?.nextCursor || !!talk?.nextCursor,
        talk: talk?.posts.filter((p) => !p.parentPostId) ?? (chapter.gate.group ? [] : null),
      };
    }),
  );
  const lastChapter = all[to];
  const of = (await clubsRepo.countActiveMembersFor(db, [read.id])).get(read.id) ?? 0;
  return {
    chapters,
    ready: { finished: lastChapter.finishedCount, of, chapterTitle: lastChapter.title },
  };
}

/** GET /meetings/:id/prep. Null is "not found": no such meeting, or no place where it is held. */
export async function meetingPrep(
  db: Db,
  viewerId: string,
  meetingId: string,
  nowMs = Date.now(),
): Promise<W.MeetingPrep | null> {
  const row = await clubsRepo.getMeetingById(db, meetingId);
  const club = row ? await clubsRepo.getClubById(db, row.clubId) : null;
  const seat = club ? await clubsRepo.getMembership(db, club.id, viewerId) : null;
  if (!row || !club || !seat || !isActiveMember(seat.status)) return null;

  const read = row.readId ? await clubsRepo.getClubById(db, row.readId) : null;
  const ahead = !row.isCancelled && row.meetingDate.getTime() > nowMs;
  const [[meeting], talk, host] = await Promise.all([
    readMeetings(db, [row], viewerId),
    read && row.fromChapterId && row.toChapterId
      ? discussed(db, viewerId, read, row.fromChapterId, row.toChapterId)
      : null,
    ahead && !row.hostId ? nextHost(db, club.id) : null,
  ]);
  return {
    meeting,
    owner: club.creatorId === viewerId,
    place: {
      kind: isBookClub(club) ? "club" : "read",
      slug: club.slug ?? club.id,
      name: club.name,
    },
    read:
      read?.currentBookId && talk
        ? {
            id: read.id,
            slug: read.slug ?? read.id,
            title: read.name,
            bookId: read.currentBookId,
          }
        : null,
    chapters: talk?.chapters ?? [],
    ready: talk?.ready ?? null,
    nextHost: host,
  };
}
