// Authors are derived from books.author_slug (there is no authors table).
import type { Db } from "../../db";
import { type BookCard, countBooksByAuthorSlug, listBooksByAuthorSlug } from "./books";

export type Author = {
  slug: string;
  name: string;
  bookCount: number;
  yearRange: { first: number; last: number } | null;
  books: BookCard[];
};

export async function getAuthor(db: Db, slug: string): Promise<Author | null> {
  const [bookList, { bookCount, first, last }] = await Promise.all([
    listBooksByAuthorSlug(db, slug),
    countBooksByAuthorSlug(db, slug),
  ]);
  if (bookList.length === 0) return null;
  return {
    slug,
    name: bookList[0].author,
    bookCount,
    yearRange: first !== null && last !== null ? { first, last } : null,
    books: bookList,
  };
}
