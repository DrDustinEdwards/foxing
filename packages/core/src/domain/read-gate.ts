// The one gate: what a person may open of a book's text, and what they may see and write in a chapter of a read. Every route that
// serves text, notes or talk asks here; what the gate refuses is left out of the answer, never sent with a flag.
// A classic's text is public. An upload is its uploader's alone, for ever. A release (slug `r_`) opens chapter by chapter to the
// seats of its reads, and whole to its writer and to the leaders of a read of it.
import type { GateAnswers, ReadErrorCode } from "@foxing/types";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db";
import { bookChapters, books, clubMembers, clubs, readChapters } from "../schema";
import { canModerate, isActiveMember } from "./membership";

export type BookFileAnswer =
  | { ok: true; openChapterIds: string[] | "all" }
  | { ok: false; code: ReadErrorCode };

/** A release keeps its `r_` slug for ever, so a paid book can never reach the public file path. */
export const isReleaseSlug = (slug: string): boolean => slug.startsWith("r_");

/** Only a catalog slug takes the public, cached file path: `u_`, `r_` and any other slug with an underscore go through the gate. */
export const isPrivateSlug = (slug: string): boolean => slug.includes("_");

/** A release holds one file per chapter, `ch-<chapter id>.xhtml`; any other file (styles, pictures) belongs to no chapter. */
export function releaseFileChapter(path: string): string | null {
  return /(?:^|\/)ch-([^/.]+)\.xhtml$/.exec(path)?.[1] ?? null;
}

/** Whether a release's file is one this viewer may have: a chapter's file needs its chapter open; any other file comes with the book. */
export function releaseFileOpen(path: string, open: string[] | "all"): boolean {
  const chapterId = releaseFileChapter(path.split("#")[0]);
  return open === "all" || chapterId === null || open.includes(chapterId);
}

/**
 * A release's manifest or position list as this viewer may see it: every entry whose `href` is a chapter they may not open is taken
 * out, so the answer never lists what it holds back.
 */
export function withoutClosedChapters(value: unknown, open: string[] | "all"): unknown {
  if (open === "all" || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value
      .filter((v) => typeof v?.href !== "string" || releaseFileOpen(v.href, open))
      .map((v) => withoutClosedChapters(v, open));
  }
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, withoutClosedChapters(v, open)]),
  );
}

/** Open: its text is ready and its time has come. A self-paced read opens every chapter at once. Nothing opens in a draft. */
export function chapterIsOpen(
  chapter: { opensAt: Date | null; status: string },
  read: { selfPaced: boolean; publishedAt: Date | null },
  nowMs: number,
): boolean {
  if (!read.publishedAt || chapter.status !== "ready") return false;
  return read.selfPaced || (chapter.opensAt !== null && chapter.opensAt.getTime() <= nowMs);
}

/**
 * The four answers for one viewer and one chapter of a read. Leaders see and write everywhere. A seat gets the text and the
 * leaders' guidance when the chapter opens, and the group's notes and talk once they finish it or choose to reveal it.
 * `publicText` is a classic, whose text a schedule never holds back.
 */
export function chapterGate(v: {
  leads: boolean;
  seated: boolean;
  open: boolean;
  finished: boolean;
  revealed: boolean;
  publicText: boolean;
  muted?: boolean;
}): GateAnswers {
  if (v.leads) return { text: true, guidance: true, group: true, write: true };
  if (!v.seated || !v.open)
    return { text: v.publicText, guidance: false, group: false, write: false };
  return { text: true, guidance: true, group: v.finished || v.revealed, write: !v.muted };
}

const refused = (code: ReadErrorCode): BookFileAnswer => ({ ok: false, code });

/** A release's chapters open to this person through their seats, or why none are. */
async function releaseAnswer(db: Db, userId: string, bookId: string): Promise<BookFileAnswer> {
  const seats = await db
    .select({
      readId: clubs.id,
      role: clubMembers.role,
      status: clubMembers.status,
      selfPaced: clubs.selfPaced,
      publishedAt: clubs.publishedAt,
    })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(and(eq(clubMembers.userId, userId), eq(clubs.currentBookId, bookId)));
  const held = seats.filter((s) => isActiveMember(s.status));
  if (held.some((s) => canModerate(s.role as "owner" | "moderator" | "member"))) {
    return { ok: true, openChapterIds: "all" };
  }
  const reads = new Map(held.filter((s) => s.publishedAt).map((s) => [s.readId, s]));
  if (reads.size === 0) {
    return refused(
      seats.some((s) => s.status === "pending_payment") ? "payment_required" : "seat_required",
    );
  }
  const chapters = await db
    .select({
      readId: readChapters.clubId,
      chapterId: readChapters.chapterId,
      opensAt: readChapters.opensAt,
      status: bookChapters.status,
    })
    .from(readChapters)
    .innerJoin(bookChapters, eq(bookChapters.id, readChapters.chapterId))
    .where(and(inArray(readChapters.clubId, [...reads.keys()]), eq(bookChapters.bookId, bookId)));
  const now = Date.now();
  const open = new Set<string>();
  for (const c of chapters) {
    const read = reads.get(c.readId);
    if (read && chapterIsOpen(c, read, now)) open.add(c.chapterId);
  }
  return open.size > 0 ? { ok: true, openChapterIds: [...open] } : refused("chapter_closed");
}

/**
 * Whether this person may open the book's files, and which chapters of them. A book that does not exist answers as one the person
 * has no seat for, so the answer never says whether a private book is there.
 */
export async function canOpenBookFile(
  db: Db,
  { userId, bookId }: { userId: string | null; bookId: string },
): Promise<BookFileAnswer> {
  const [book] = await db
    .select({
      slug: books.slug,
      sourceType: books.sourceType,
      addedBy: books.addedBy,
      withdrawnBy: books.withdrawnBy,
      fileStatus: books.fileStatus,
    })
    .from(books)
    .where(eq(books.id, bookId))
    .limit(1);
  if (!book) return refused("seat_required");
  const owns = !!userId && book.addedBy === userId;
  // The slug decides a release before anything else does, so no other column can ever make one public.
  if (isReleaseSlug(book.slug)) {
    // An admin's withdrawal closes the files to everyone at once; a writer's own keeps them for the seats that have them.
    if (book.withdrawnBy === "admin" || !userId) return refused("seat_required");
    if (owns) return { ok: true, openChapterIds: "all" };
    return releaseAnswer(db, userId, bookId);
  }
  if (book.sourceType === "catalog") return { ok: true, openChapterIds: "all" };
  // An upload: never anyone's but its uploader's. A listing has no file, and neither has any slug the rules above do not name.
  if (book.sourceType !== "upload" || !owns) return refused("seat_required");
  if (book.fileStatus === "preparing") return refused("file_preparing");
  return { ok: true, openChapterIds: "all" };
}

export async function chapterOpenFor(
  db: Db,
  { userId, bookId, chapterId }: { userId: string | null; bookId: string; chapterId: string },
): Promise<boolean> {
  const answer = await canOpenBookFile(db, { userId, bookId });
  return (
    answer.ok && (answer.openChapterIds === "all" || answer.openChapterIds.includes(chapterId))
  );
}
