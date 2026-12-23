import { opensInReader } from "@foxing/client/read-words";

/** Where a link to a book goes: its page, or the reader for a book with no page. */
export const bookHref = (slug: string) => `/${opensInReader(slug) ? "read" : "books"}/${slug}`;
