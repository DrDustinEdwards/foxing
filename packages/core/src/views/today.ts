// GET /today: the first screen. Each read the viewer has a seat in, with the chapter that is theirs to read now.
import type * as W from "@foxing/types";
import type { Db } from "../db";
import { readGate, type ReadGate } from "../domain/read-gate";
import { seatToday } from "../domain/today";
import * as profilesRepo from "../repositories/profiles";
import * as todayRepo from "../repositories/today";
import type { SeatChapter } from "../repositories/today";
import { readClubs } from "./reads";
import { bookRefs, ms } from "./wire";

/** One of the seat's own chapters, with the read's gate saying what of it the seat may see. */
function chapterItem(c: SeatChapter, gate: ReadGate): W.ReadChapterItem {
  return {
    chapterId: c.chapterId,
    title: c.title,
    opensAt: c.opensAt ? ms(c.opensAt) : null,
    reachedAt: c.reachedAt ? ms(c.reachedAt) : null,
    finishedAt: c.finishedAt ? ms(c.finishedAt) : null,
    revealedAt: c.revealedAt ? ms(c.revealedAt) : null,
    isOpen: gate.isOpen(c.chapterId),
    gate: gate.answers(c.chapterId),
  };
}

/** A release keeps its `r_` slug for ever; any other book outside the catalog is a listing. */
const readBookKind = (slug: string, sourceType: string | null): W.ReadBookKind =>
  slug.startsWith("r_") ? "release" : sourceType === "catalog" ? "classic" : "listing";

/** The card of a read that waits on the viewer. */
function waitingCard(
  w: todayRepo.WaitingRead,
  books: Map<string, W.BookRef>,
  leaders: Map<string, W.ProfileSummary>,
  ownClubs: Map<string, W.BookClubRef>,
  nowMs: number,
): W.MyReadCard {
  const { read } = w;
  const book = read.currentBookId ? (books.get(read.currentBookId) ?? null) : null;
  const started = read.selfPaced || (w.firstOpensAt !== null && w.firstOpensAt.getTime() <= nowMs);
  return {
    id: read.id,
    slug: read.slug,
    title: read.name,
    about: read.description,
    coverUrl: read.coverUrl,
    visibility: read.visibility as W.ReadCard["visibility"],
    isVerified: read.isVerified,
    state: started ? "running" : "open",
    leader: leaders.get(read.creatorId) ?? null,
    book,
    bookKind: book ? readBookKind(book.slug, w.bookSourceType) : null,
    selfPaced: read.selfPaced,
    adultsOnly: read.adultsOnly,
    startsOn: read.startsOn,
    price:
      read.priceCents !== null && read.currency && read.priceKind && read.priceKind !== "group"
        ? {
            cents: read.priceCents,
            currency: read.currency,
            kind: read.priceKind as W.ReadPrice["kind"],
          }
        : null,
    seatsTaken: w.seatsTaken,
    canJoin: read.maxMembers === null || w.seatsTaken < read.maxMembers,
    full: read.maxMembers !== null && w.seatsTaken >= read.maxMembers,
    club: (read.clubId && ownClubs.get(read.clubId)) || null,
    seat: { role: w.role as W.SeatRole, status: w.status as W.SeatStatus },
  };
}

export async function today(db: Db, userId: string, nowMs: number): Promise<W.TodayPage> {
  const [seats, chapters, waits] = await Promise.all([
    todayRepo.seatedReads(db, [userId]),
    todayRepo.seatChapters(db, [userId]),
    todayRepo.waitingReads(db, userId),
  ]);
  const [books, notes, leaders, gates, ownClubs] = await Promise.all([
    bookRefs(db, [...seats.map((s) => s.bookId), ...waits.map((w) => w.read.currentBookId)]),
    todayRepo.leaderNoteCounts(
      db,
      seats.map((s) => s.readId),
      nowMs,
    ),
    profilesRepo.getProfileSummaries(
      db,
      waits.map((w) => w.read.creatorId),
    ),
    Promise.all(seats.map((s) => readGate(db, userId, s.readId, new Date(nowMs)))),
    readClubs(
      db,
      waits.map((w) => w.read),
    ),
  ]);
  const waiting = waits.map((w) => waitingCard(w, books, leaders, ownClubs, nowMs));
  const noteCount = new Map(notes.map((n) => [`${n.readId}/${n.chapterId}`, n.count]));

  const reads = seats.flatMap((seat, i): W.TodayRead[] => {
    const book = seat.bookId ? books.get(seat.bookId) : undefined;
    const gate = gates[i];
    if (!book || !gate) return [];
    const mine = chapters.filter((c) => c.readId === seat.readId);
    const t = seatToday(mine, seat.selfPaced, nowMs);
    const item = (c: SeatChapter | null) => (c ? chapterItem(c, gate) : null);
    return [
      {
        read: { id: seat.readId, slug: seat.slug, title: seat.title, book },
        chapter: item(t.chapter),
        continueWith: item(t.continueWith),
        hasIntro: t.chapter?.hasIntro ?? false,
        leaderNoteCount: t.chapter
          ? (noteCount.get(`${seat.readId}/${t.chapter.chapterId}`) ?? 0)
          : 0,
        behind: t.behind,
        nextOpensAt: t.nextOpensAt,
        chaptersFinished: t.chaptersFinished,
        chapterCount: t.chapterCount,
        streak: t.streak,
      },
    ];
  });
  return { reads, waiting };
}
