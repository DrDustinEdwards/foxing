// A book's talk page (its forum) on the phone: the words of a chapter's row, and where its screens lead.
import type * as W from "@foxing/types";

/** Where a book's name goes: its page, or for a writer's release, which has none, the book itself. */
export const bookPath = (book: Pick<W.BookRef, "id" | "slug">) =>
  book.slug.includes("_") ? `/reader/${book.id}` : `/book/${book.slug}`;

/** `id` is the book's id or slug. */
export const bookTalkPath = (id: string) => `/book/${id}/talk`;

/** A chapter's thread is found by asking for it: the server makes it on first need, or refuses a chapter not yet reached. */
export const forumChapterPath = (id: string, chapterId: string) =>
  `${bookTalkPath(id)}?chapter=${encodeURIComponent(chapterId)}`;

/** Under a chapter's title. A closed chapter says nothing of how much is in it. */
export const chapterLine = (c: Pick<W.ForumChapter, "open" | "postCount">) =>
  !c.open ? "Opens when you get here" : c.postCount === 1 ? "1 post" : `${c.postCount} posts`;

/** Where a thread came from: the book's talk page for a forum's thread, else its read. */
export const threadHome = (read: W.ReadRef) =>
  read.bookSlug ? bookTalkPath(read.bookSlug) : `/reads/${read.id}`;

/** The small line over a thread's posts. */
export const threadContext = (read: W.ReadRef) =>
  read.bookSlug ? `Talk about ${read.title}` : read.title;

/** The server's refusal of a chapter the reader has not reached. */
export const isChapterClosed = (error: unknown) =>
  (error as { code?: unknown } | null)?.code === "chapter_closed";

/** What an empty list of discussions says; `search` is the state of the search when one was asked for. */
export function noThreadsLine(search: { isPending: boolean; isError: boolean } | null) {
  if (!search) return "No discussions yet.";
  if (search.isPending) return "Searching...";
  return search.isError ? "The search did not work. Try again." : "Nothing mentions that.";
}
