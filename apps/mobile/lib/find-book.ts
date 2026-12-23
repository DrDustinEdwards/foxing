import type * as W from "@foxing/types";
import { api } from "@/lib/api";

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** The catalog's book whose title begins with this one, by an author of this surname when one is known; or null. */
export async function findCatalogBook(
  rawTitle: string,
  author: string | null,
): Promise<W.BookCard | null> {
  // Goodreads titles carry the series in brackets: "Dune (Dune, #1)".
  const title = norm(rawTitle.replace(/\s*\([^)]*#\d+[^)]*\)\s*$/, ""));
  const surname =
    norm(author ?? "")
      .split(" ")
      .pop() ?? "";
  // A title with no a-z0-9 (non-Latin, punctuation) would match any book by that surname.
  if (!title) return null;
  const page = await api.get<W.SearchPage>(
    `/search?q=${encodeURIComponent(`${title} ${surname}`.trim())}`,
  );
  return (
    page.books.find(
      (b) => norm(b.title).startsWith(title) && (!surname || norm(b.author).includes(surname)),
    ) ?? null
  );
}
