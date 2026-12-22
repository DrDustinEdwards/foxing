// A chapter's page in a read: its intro, the viewer's own notes, the leaders' notes, the group's notes and the chapter's thread. The
// gate answers for each part, and a part it holds back is null, never an empty list: the page can say "finish the chapter to see this".
import type * as W from "@foxing/types";
import type { Db } from "../db";
import { chapterNotes, myBookNotes } from "../domain/note-lists";
import { readGate } from "../domain/read-gate";
import * as readTalk from "../domain/read-talk";
import * as clubsRepo from "../repositories/clubs";
import { readCards, readChapterItems, readIntros } from "./reads";

/** GET /reads/:id/chapters/:chapterId. Null is "not found": no such read or chapter, or no seat in it. */
export async function chapterPage(
  db: Db,
  viewerId: string,
  idOrSlug: string,
  chapterId: string,
): Promise<W.ChapterPage | null> {
  const read =
    (await clubsRepo.getClubById(db, idOrSlug)) ?? (await clubsRepo.getClubBySlug(db, idOrSlug));
  const [gate, seat] = read
    ? await Promise.all([
        readGate(db, viewerId, read.id),
        clubsRepo.getMembership(db, read.id, viewerId),
      ])
    : [null, null];
  if (!read?.currentBookId || !gate?.seat || !seat) return null;

  const chapters = await readChapterItems(db, read, seat);
  const at = chapters.findIndex((c) => c.chapterId === chapterId);
  if (at < 0) return null;
  const chapter = chapters[at];

  const [[card], intros, mine, shared, thread] = await Promise.all([
    readCards(db, [read]),
    chapter.gate.guidance ? readIntros(db, read.id) : null,
    myBookNotes(db, viewerId, read.currentBookId, chapterId),
    chapterNotes(db, viewerId, gate, chapterId),
    chapter.gate.group ? readTalk.chapterThread(db, read.id, chapterId) : null,
  ]);
  if (!card.book || !card.bookKind) return null;
  return {
    read: {
      id: card.id,
      slug: card.slug,
      title: card.title,
      book: card.book,
      bookKind: card.bookKind,
    },
    chapter,
    previousChapterId: chapters[at - 1]?.chapterId ?? null,
    nextChapterId: chapters[at + 1]?.chapterId ?? null,
    intro: intros?.get(chapterId) ?? null,
    mine,
    leaderNotes: shared.leader,
    groupNotes: shared.group,
    thread: thread ? await readTalk.threadPage(db, viewerId, thread.id) : null,
  };
}
