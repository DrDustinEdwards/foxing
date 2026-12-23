// A book club and its reads in the phone's lists: the words of a row, and which screen a row or an invite opens.
import { readLine } from "@foxing/client/read-words";
import type * as W from "@foxing/types";

/** A read or a book club as one row of a list. */
export interface ListRow {
  id: string;
  coverUrl: string | null;
  title: string;
  /** The book, under the title. */
  book: string | null;
  line: string;
  /** What it is about, for a row of things the reader may not know. */
  about?: string | null;
  href: string;
}

export const memberCount = (n: number) => `${n} ${n === 1 ? "member" : "members"}`;

/** What the club reads now, newest first. */
const clubReading = (club: Pick<W.BookClubCard, "reading">) =>
  club.reading[0]?.book?.title ?? "Between books";

/** `code` opens a link-only club to a person who is not in it yet. */
export const clubPath = (id: string, code?: string) =>
  `/clubs/${id}${code ? `?code=${encodeURIComponent(code)}` : ""}`;

export const clubRow = (club: W.BookClubCard | W.MyBookClubCard): ListRow => ({
  id: club.id,
  coverUrl: club.coverUrl ?? club.reading[0]?.book?.coverUrl ?? null,
  title: club.name,
  book: clubReading(club),
  line: `${memberCount(club.memberCount)}${"seat" in club && club.seat.status === "requested" ? " · Asked to join" : ""}`,
  href: clubPath(club.id),
});

/** `price` is what a seat costs in this app, or null where none may be shown. */
export const readRow = (read: W.ReadCard, price: string | null): ListRow => ({
  id: read.id,
  coverUrl: read.book?.coverUrl ?? read.coverUrl,
  title: read.title,
  book: read.book?.title ?? null,
  line: readLine(read, price),
  href: `/reads/${read.id}`,
});

/**
 * Whether a read's page or an invite's preview is a book club's row: published, with no book, no chapters and no club of its own.
 * A preview and a page without a seat are only ever of a published row, so they carry no `publishedAt`.
 */
export const isClubRow = (page: {
  read: Pick<W.ReadCard, "book" | "club"> & { publishedAt?: number | null };
  chapters: readonly unknown[];
}) =>
  !page.read.book &&
  !page.read.club &&
  page.chapters.length === 0 &&
  page.read.publishedAt !== null;

/** Where an invite code lands once the reader is signed in: the club's page or the read's, opened with the code. */
export const joinLanding = (preview: Pick<W.JoinPreview, "read" | "chapters">, code: string) =>
  isClubRow(preview)
    ? clubPath(preview.read.id, code)
    : `/reads/${preview.read.id}?code=${encodeURIComponent(code)}`;

/** Where "Pick our next book" goes: a read published in the same call is open, a dated one is still its leader's draft. */
export const startedReadPath = (read: Pick<W.ReadInfo, "id" | "publishedAt">) =>
  read.publishedAt ? `/reads/${read.id}` : `/reads/${read.id}/lead`;
