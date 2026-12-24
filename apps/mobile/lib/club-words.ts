// A book club and its reads in the phone's lists: the words of a row, and which screen a row or an invite opens.
import { readLine, count, personName } from "@foxing/client/read-words";
import type * as W from "@foxing/types";
import type { Href } from "expo-router";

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
  href: Href;
}

export const memberCount = (n: number) => count(n, "member");

/** What the club reads now, newest first. */
const clubReading = (club: Pick<W.BookClubCard, "reading">) =>
  club.reading[0]?.book?.title ?? "Between books";

/** `code` opens a link-only club to a person who is not in it yet. */
export const clubPath = (id: string, code?: string): Href =>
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

/** Where an invite code lands once the reader is signed in: the club's page or the read's, opened with the code. */
export const joinLanding = (
  preview: { isClub: boolean; read: { id: string } },
  code: string,
): Href =>
  preview.isClub
    ? clubPath(preview.read.id, code)
    : `/reads/${preview.read.id}?code=${encodeURIComponent(code)}`;

/** Where "Pick our next book" goes: a read published in the same call is open, a dated one is still its leader's draft. */
export const startedReadPath = (read: Pick<W.ReadInfo, "id" | "publishedAt">): Href =>
  read.publishedAt ? `/reads/${read.id}` : `/reads/${read.id}/lead`;

/** A writer's book with a newest chapter, as one row of a list. */
export const releaseRow = (r: W.WriterRelease, about: string | null): ListRow => ({
  id: r.book.id,
  coverUrl: r.book.coverUrl,
  title: r.book.title,
  book: personName(r.writer),
  about,
  line: `Newest chapter ${new Date(r.lastOpenedAt).toLocaleDateString(undefined, { dateStyle: "medium" })}`,
  href: `/writers/${r.writer.username}`,
});
