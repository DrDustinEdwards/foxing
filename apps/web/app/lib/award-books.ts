import { plural } from "@drdustinedwards/site-helpers/text";

/** How many books an award's page lists. A prize given to an author lists all of a winner's books, so they are not winners. */
export const awardBooks = (books: number, scope: string | null) =>
  `${plural(books, "book")}${scope === "author" ? " by the winners" : ""}`;
