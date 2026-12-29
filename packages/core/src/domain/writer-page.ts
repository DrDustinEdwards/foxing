// What a writer's page opens of a release, and to whom. The page is one published row of `clubs` with no book, marked `is_writer`;
// its members are its seats, and `read_chapters` on that row holds when each chapter opens to them. A release is on the page while
// `free_chapters` is set: that many of its first chapters are free to everyone as they open, and the rest `free_after_days` later, or
// never. A release its writer took off the page, or withdrew, is closed there to members too, so it can go to Amazon's KDP Select.
import { listChapters } from "./chapters";
import { and, eq, inArray } from "drizzle-orm";
import { chunked, type Db } from "../db";
import { bookChapters, type books, clubMembers, clubs, profiles, readChapters } from "../schema";
import { getMembership } from "../repositories/clubs";
import { blockedWithLeaders } from "../repositories/safety";
import { domainErrors } from "./errors";
import { isActiveMember } from "./membership";
import { DAY_MS } from "../time";

export type PageBook = Pick<
  typeof books.$inferSelect,
  "id" | "addedBy" | "freeChapters" | "freeAfterDays" | "withdrawnAt"
>;

export interface PageChapter {
  bookId: string;
  chapterId: string;
  title: string;
  isBody: boolean;
  isReady: boolean;
  /** When the writer set it to open to members; null when they have not. */
  opensAt: Date | null;
  /** When it opens to members and to everyone; null for not planned, or not ready. */
  membersAt: Date | null;
  freeAt: Date | null;
}

export const isOnPage = (book: PageBook) => book.freeChapters !== null && !book.withdrawnAt;

type ChapterRow = Omit<PageChapter, "isReady" | "membersAt" | "freeAt"> & {
  status: string;
  readyAt: Date | null;
};

/** `chapters` is the whole book in order: a page of front matter is as free as the chapter it comes before. */
function pageOpenings(book: PageBook, chapters: ChapterRow[]): PageChapter[] {
  let body = 0;
  return chapters.map(({ status, readyAt, ...c }) => {
    if (c.isBody) body++;
    const planned = isOnPage(book) && status === "ready" ? c.opensAt : null;
    // A chapter that was not ready on its day opened when it was.
    const membersAt = planned && readyAt && readyAt > planned ? readyAt : planned;
    // A page that is not a chapter counts as the chapter after it.
    const wait = (c.isBody ? body : body + 1) <= (book.freeChapters ?? 0) ? 0 : book.freeAfterDays;
    const freeAt =
      membersAt && wait !== null ? new Date(membersAt.getTime() + wait * DAY_MS) : null;
    return { ...c, isReady: status === "ready", membersAt, freeAt };
  });
}

/** Every chapter of these releases with its times on the writer's page, in book order. */
export async function pageChapters(
  db: Db,
  pageId: string,
  onPage: PageBook[],
): Promise<Map<string, PageChapter[]>> {
  const rows: ChapterRow[] = [];
  for (const ids of chunked(onPage.map((b) => b.id)))
    rows.push(
      ...(await db
        .select({
          bookId: bookChapters.bookId,
          chapterId: bookChapters.id,
          title: bookChapters.title,
          isBody: bookChapters.isBody,
          status: bookChapters.status,
          readyAt: bookChapters.readyAt,
          opensAt: readChapters.opensAt,
        })
        .from(bookChapters)
        .leftJoin(
          readChapters,
          and(eq(readChapters.chapterId, bookChapters.id), eq(readChapters.clubId, pageId)),
        )
        .where(inArray(bookChapters.bookId, ids))
        .orderBy(bookChapters.position)),
    );
  return new Map(
    onPage.map((b) => [
      b.id,
      pageOpenings(
        b,
        rows.filter((r) => r.bookId === b.id),
      ),
    ]),
  );
}

/** The writer's page with what this viewer may open there: members' chapters, and free ones unless the page is for adults. */
export async function pageFor(db: Db, writerId: string, viewerId: string | null) {
  const [row] = await db
    .select({ page: clubs, status: clubMembers.status, adult: profiles.adultConfirmedAt })
    .from(clubs)
    .leftJoin(
      clubMembers,
      and(eq(clubMembers.clubId, clubs.id), eq(clubMembers.userId, viewerId ?? "")),
    )
    .leftJoin(profiles, eq(profiles.id, viewerId ?? ""))
    .where(and(eq(clubs.creatorId, writerId), eq(clubs.isWriter, true)));
  if (!row || row.page.cancelledAt) return null;
  const { page, status, adult } = row;
  return {
    page,
    // A page made adults only after someone joined is closed to them too until they are known to be an adult.
    member: !!status && isActiveMember(status) && (!page.adultsOnly || !!adult),
    free: page.visibility === "public" && (!page.adultsOnly || !!adult),
  };
}

export const openTo = (
  chapter: PageChapter,
  viewer: { member: boolean; free: boolean },
  now: Date,
): boolean =>
  (viewer.member && !!chapter.membersAt && chapter.membersAt <= now) ||
  (viewer.free && !!chapter.freeAt && chapter.freeAt <= now);

/** The chapters of a release its writer's page opens to this viewer, signed in or not. */
export async function pageAccess(
  db: Db,
  viewerId: string | null,
  book: PageBook,
  now: Date,
): Promise<Set<string>> {
  if (!book.addedBy || !isOnPage(book)) return new Set();
  const viewer = await pageFor(db, book.addedBy, viewerId);
  if (!viewer?.member && !viewer?.free) return new Set();
  const chapters = (await pageChapters(db, viewer.page.id, [book])).get(book.id) ?? [];
  return new Set(chapters.filter((c) => openTo(c, viewer, now)).map((c) => c.chapterId));
}

/** Whether every chapter of a book is written: one with a draft in it is not sold. */
export async function allChaptersReady(db: Db, bookId: string): Promise<boolean> {
  const chapters = await listChapters(db, bookId);
  return chapters.length > 0 && chapters.every((c) => c.status === "ready");
}

/** Whether this person may support this writer: anyone who can see the page, which for a closed one is its members. */
export async function requireSupporter(
  db: Db,
  page: typeof clubs.$inferSelect,
  userId: string,
): Promise<void> {
  const seat = await getMembership(db, page.id, userId);
  const sees = page.visibility === "public" || (!!seat && isActiveMember(seat.status));
  if (
    !sees ||
    seat?.status === "banned" ||
    page.cancelledAt ||
    (await blockedWithLeaders(db, [userId], page.id)).size > 0
  )
    throw domainErrors.notFound("Writer not found.");
}
