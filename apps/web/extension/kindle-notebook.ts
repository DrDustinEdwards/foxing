// Reads the reader's own Kindle highlights from Amazon's notebook page (read.amazon.com/notebook) as that page shows them: the
// book that is open there, and the highlights Amazon has put on the page so far. Nothing is asked of Amazon from here.
import type { Notebook } from "./messages";

const text = (node: Element | null | undefined) =>
  node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const value = (doc: Document, selector: string) =>
  doc.querySelector<HTMLInputElement>(selector)?.value.trim() ?? "";

/** The notebook's open book and its highlights, or null on any other page. */
export function readNotebook(doc: Document): Notebook | null {
  const { hostname, pathname } = doc.location;
  if (
    !/^read\.amazon\.(com|ca|de|fr|es|it|in|co\.uk|co\.jp|com\.au|com\.br|com\.mx)$/.test(hostname)
  )
    return null;
  if (!pathname.startsWith("/notebook")) return null;
  const asin = value(doc, "#kp-notebook-annotations-asin");
  // The list of books names each by its ASIN; the pane beside it repeats the open one's title and author.
  const listed = asin ? doc.getElementById(asin) : null;
  const title =
    text(doc.querySelector("h3.kp-notebook-metadata")) ||
    text(listed?.querySelector("h2.kp-notebook-searchable"));
  if (!title) return null;
  const author = (
    text(doc.querySelector("p.kp-notebook-metadata.a-spacing-none")) ||
    text(listed?.querySelector("p.kp-notebook-searchable"))
  ).replace(/^by:?\s+/i, "");

  const highlights = [...doc.querySelectorAll("#kp-notebook-annotations > .a-row.a-spacing-base")]
    .map((row) => ({
      quote: text(row.querySelector("#highlight")),
      note: text(row.querySelector("#note")),
      location: row.querySelector<HTMLInputElement>("#kp-annotation-location")?.value.trim() ?? "",
    }))
    .filter((h) => h.quote || h.note);
  return {
    asin,
    title,
    author,
    highlights,
    more: !!value(doc, ".kp-notebook-annotations-next-page-start"),
  };
}
