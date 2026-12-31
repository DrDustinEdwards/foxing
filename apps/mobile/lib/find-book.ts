import type * as W from "@foxing/types";
import { api } from "@/lib/api";

/** Letters and numbers of any script, with accents taken off, so "Les Misérables" meets "Les Miserables". */
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The catalog's books of this title, else those whose title goes on after it, by an author of this surname when one is known. */
export async function findCatalogBooks(
  rawTitle: string,
  author: string | null,
): Promise<W.BookCard[]> {
  // Goodreads titles carry the series in brackets: "Dune (Dune, #1)".
  const title = norm(rawTitle.replace(/\s*\([^)]*#\d+[^)]*\)\s*$/, ""));
  const surname =
    norm(author ?? "")
      .split(" ")
      .pop() ?? "";
  // A title of punctuation alone would match any book by that surname.
  if (!title) return [];
  const page = await api.get<W.SearchPage>(
    `/search?q=${encodeURIComponent(`${title} ${surname}`.trim())}`,
  );
  const theirs = page.books.filter((b) => !surname || norm(b.author).split(" ").includes(surname));
  const same = theirs.filter((b) => norm(b.title) === title);
  // The catalog's title may carry a subtitle.
  return same.length > 0 ? same : theirs.filter((b) => norm(b.title.split(/[:;(]/)[0]!) === title);
}

/** The title a shop's or a book site's link to one book spells out; null when it names none. */
export function titleFromBookUrl(input: string): string | null {
  const link = input.trim();
  let parts: string[];
  try {
    const { pathname } = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`);
    parts = pathname.split("/").map(decodeURIComponent);
  } catch {
    return null;
  }
  // Amazon's path is /Title-Words/dp/ISBN/ref=..., so the title is what comes before the store's own number.
  const shop = parts.findIndex((p) => p === "dp" || p === "gp");
  const slug = (shop > 0 ? parts.slice(0, shop) : parts).filter(Boolean).pop() ?? "";
  const title = slug
    .replace(/\.html?$/i, "")
    .replace(/^\d+[._-]/, "")
    .replace(/[\s._-]+/g, " ")
    .trim();
  return /\p{L}/u.test(title) ? title : null;
}
