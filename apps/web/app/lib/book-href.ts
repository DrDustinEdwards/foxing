import { opensInReader } from "@foxing/client/book-links";

/** Where a link to a book goes: its page, or the reader for a book with no page. */
export const bookHref = (slug: string) => `/${opensInReader(slug) ? "read" : "books"}/${slug}`;

/** A read's page, by its address where it has one. */
export const readPath = (read: { id: string; slug: string | null }) =>
  `/reads/${read.slug ?? read.id}`;

/** A shop link's `ping`: the browser posts here as the link is followed, on a page that runs no React too. */
export const buyPing = (retailer: string) =>
  retailer === "library" ? undefined : `/api/v1/buy-clicks/${retailer}`;
