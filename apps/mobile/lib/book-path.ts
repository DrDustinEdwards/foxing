import { opensInReader } from "@foxing/client/book-links";
import type { Href } from "expo-router";

/** Where a book opens: the reader when Foxing has its text, its page when it does not (an imported or a listed book). */
export const bookPath = (book: { id: string; slug: string; readable?: boolean }): Href =>
  book.readable || opensInReader(book.slug) ? `/reader/${book.id}` : `/book/${book.slug}`;
