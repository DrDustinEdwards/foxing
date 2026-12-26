// Reads the book a web page is about from what the page says of itself: the standard book label many stores and publishers carry
// (schema.org Book), a book's Open Graph tags, and Amazon's own layout, which has neither.
import type { PageBook } from "./messages";

const text = (node: Element | null | undefined) =>
  node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const isbn13 = (value: unknown) => {
  const digits = String(value ?? "").replace(/[^\d]/g, "");
  return /^97[89]\d{10}$/.test(digits) ? digits : null;
};

type Labeled = Record<string, unknown>;

/** Every labeled thing in the page's JSON-LD, lists and graphs opened out. */
function* labeled(doc: Document): Generator<Labeled> {
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    let data: unknown;
    try {
      data = JSON.parse(script.textContent ?? "");
    } catch {
      continue;
    }
    const open: unknown[] = [data];
    while (open.length) {
      const next = open.pop();
      if (Array.isArray(next)) open.push(...next);
      else if (next && typeof next === "object") {
        yield next as Labeled;
        open.push((next as Labeled)["@graph"], (next as Labeled).mainEntity);
      }
    }
  }
}

/** The first name listed: Goodreads and Bookshop list the writer first, then editors and introducers with nothing to tell them apart. */
const firstName = (value: unknown): string =>
  (Array.isArray(value) ? value : [value])
    .map((v) => (typeof v === "string" ? v : ((v as Labeled | null)?.name ?? "")))
    .find((v): v is string => typeof v === "string" && !!v) ?? "";

function fromLabel(doc: Document): PageBook | null {
  for (const thing of labeled(doc)) {
    const types = ([] as unknown[]).concat(thing["@type"] ?? []);
    if (!types.includes("Book") || typeof thing.name !== "string") continue;
    const editions = ([] as unknown[]).concat(thing.workExample ?? []) as Labeled[];
    return {
      title: thing.name,
      author: firstName(thing.author),
      isbn13: isbn13(thing.isbn) ?? editions.map((e) => isbn13(e?.isbn)).find(Boolean) ?? null,
    };
  }
  return null;
}

const meta = (doc: Document, property: string) =>
  doc.querySelector<HTMLMetaElement>(`meta[property="${property}"]`)?.content.trim() ?? "";

function fromOpenGraph(doc: Document): PageBook | null {
  if (!/^books?(\.book)?$/.test(meta(doc, "og:type")) || !meta(doc, "og:title")) return null;
  const author = meta(doc, "book:author") || meta(doc, "books:author");
  return {
    title: meta(doc, "og:title"),
    // Some sites give the author as the address of a page about them.
    author: /^https?:/.test(author) ? "" : author,
    isbn13: isbn13(meta(doc, "book:isbn") || meta(doc, "books:isbn")),
  };
}

function fromAmazon(doc: Document): PageBook | null {
  const title = text(doc.querySelector("#productTitle, #ebooksProductTitle"));
  // Only a book's byline names contributors; anything else sold there names a brand.
  const authors = [...doc.querySelectorAll("#bylineInfo .author")];
  if (!title || authors.length === 0) return null;
  const written = authors.find((a) => /\(Author\)/i.test(text(a))) ?? authors[0];
  const details = text(
    doc.querySelector(
      "#detailBullets_feature_div, #productDetailsTable, #rich_product_information",
    ),
  );
  return {
    title,
    // The byline holds links with no words (a follow button, a pop-up) beside the name.
    author: [...written.querySelectorAll("a")].map(text).find(Boolean) ?? "",
    isbn13: isbn13(/ISBN-13\D{0,12}([\d-]{13,17})/.exec(details)?.[1]),
  };
}

/** The book this page is about, or null when it does not say it is about one. */
export function readPageBook(doc: Document): PageBook | null {
  return (
    (/(^|\.)amazon\.[a-z.]{2,6}$/.test(doc.location.hostname) ? fromAmazon(doc) : null) ??
    fromLabel(doc) ??
    fromOpenGraph(doc)
  );
}
