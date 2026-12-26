// Telling that two listings are the same book from their titles and authors alone: a reader's imported row against Foxing's catalog
// (shelf-import.ts), and a bookstore's page against the Chrome extension's list. Plain text work, so it runs in a browser too.
import { normalizeText } from "./text";

/** Words with their accents folded and a space for each run of punctuation, in any script. */
export const norm = (s: string) => normalizeText(s.replace(/[^\p{L}\p{M}\p{N}]+/gu, " "));

/** An author's surname as their last word; empty when there is no author. */
export const surname = (author: string) => norm(author).split(" ").pop() ?? "";

/**
 * The names a title goes by: whole, and without what a store or a list adds after it, a subtitle or brackets ("Dune (Dune, #1)",
 * "Emma: A Novel"). A title of punctuation alone has none, so it never matches every book by its author.
 */
export function titleNames(title: string): string[] {
  const whole = norm(title);
  const short = norm(title.split(/[:;(]/)[0]);
  return [...new Set([whole, short])].filter(Boolean);
}

/** Finds a listing's book among `books`: one of its title's names is one of theirs, and its author's surname is in their author. */
export function matchBook<B extends { title: string; author: string }>(
  listing: { title: string; author: string },
  books: Iterable<B>,
): B | null {
  const names = titleNames(listing.title);
  const by = surname(listing.author);
  if (names.length === 0 || !by) return null;
  for (const book of books) {
    if (!norm(book.author).split(" ").includes(by)) continue;
    if (titleNames(book.title).some((name) => names.includes(name))) return book;
  }
  return null;
}
