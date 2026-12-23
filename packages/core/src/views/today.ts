// GET /today: the first screen. Each read the viewer has a seat in, with the chapter that is theirs to read now.
import type * as W from "@foxing/types";
import type { Db } from "../db";
import { type ReadGate, readGates } from "../domain/read-gate";
import { seatToday } from "../domain/today";
import * as todayRepo from "../repositories/today";
import type { SeatChapter } from "../repositories/today";
import { readCards, withSeats } from "./reads";
import { bookRefs, ms } from "./wire";

/** One of the seat's own chapters, with the read's gate saying what of it the seat may see. */
function chapterItem(c: SeatChapter, gate: ReadGate): W.ReadChapterItem {
  return {
    chapterId: c.chapterId,
    title: c.title,
    opensAt: ms(c.opensAt),
    reachedAt: ms(c.reachedAt),
    finishedAt: ms(c.finishedAt),
    revealedAt: ms(c.revealedAt),
    isOpen: gate.isOpen(c.chapterId),
    gate: gate.answers(c.chapterId),
  };
}

export async function today(db: Db, userId: string, nowMs: number): Promise<W.TodayPage> {
  const [seats, chapters, waits] = await Promise.all([
    todayRepo.seatedReads(db, [userId]),
    todayRepo.seatChapters(db, [userId]),
    todayRepo.waitingReads(db, userId),
  ]);
  const readIds = seats.map((s) => s.readId);
  const [books, notes, gates, cards] = await Promise.all([
    bookRefs(
      db,
      seats.map((s) => s.bookId),
    ),
    todayRepo.leaderNoteCounts(db, readIds, nowMs),
    readGates(db, userId, readIds, new Date(nowMs)),
    readCards(
      db,
      waits.map((w) => w.read),
      nowMs,
    ),
  ]);
  const noteCount = new Map(notes.map((n) => [`${n.readId}/${n.chapterId}`, n.count]));

  const reads = seats.flatMap((seat): W.TodayRead[] => {
    const book = seat.bookId ? books.get(seat.bookId) : undefined;
    const gate = gates.get(seat.readId);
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
  return { reads, waiting: withSeats(waits, cards) };
}
