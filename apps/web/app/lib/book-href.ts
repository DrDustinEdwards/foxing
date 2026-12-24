import { opensInReader } from "@foxing/client/book-links";

/** Where a link to a book goes: its page, or the reader for a book with no page. */
export const bookHref = (slug: string) =>
  `/${opensInReader(slug) ? "read" : "books"}/${slug}`;

/** A read's page, by its address where it has one. */
export const readPath = (read: { id: string; slug: string | null }) =>
  `/reads/${read.slug ?? read.id}`;
