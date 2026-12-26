// Reads the book a web page is about from what the page says of itself: the standard book label many stores and publishers carry
// (schema.org Book), a book's Open Graph tags, and Amazon's own layout, which has neither.
import type { PageBook } from "./messages";

const text = (node: Element | null | undefined) =>
  node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const isbn13 = (value: unknown) => {
  const digits = String(value ?? "").replace(/[^\d]/g, "");
  return /^97[89]\d{10}$/.test(digits) ? digits : null;
};

type Labelled = Record<string, unknown>;

/** Every labelled thing in the page's JSON-LD, lists and graphs opened out. */
function* labelled(doc: Document): Generator<Labelled> {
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
        yield next as Labelled;
        open.push((next as Labelled)["@graph"], (next as Labelled).mainEntity);
      }
    }
  }
}

const names = (value: unknown): string =>
  (Array.isArray(value) ? value : [value])
    .map((v) => (typeof v === "string" ? v : ((v as Labelled | null)?.name ?? "")))
    .filter((v): v is string => typeof v === "string" && !!v)
    .join(", ");

function fromLabel(doc: Document): PageBook | null {
  for (const thing of labelled(doc)) {
    const types = ([] as unknown[]).concat(thing["@type"] ?? []);
    if (!types.includes("Book") || typeof thing.name !== "string") continue;
    const editions = ([] as unknown[]).concat(thing.workExample ?? []) as Labelled[];
    return {
      title: thing.name,
      author: names(thing.author),
      isbn13: isbn13(thing.isbn) ?? editions.map((e) => isbn13(e.isbn)).find(Boolean) ?? null,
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
    author: text(written.querySelector("a")),
    isbn13: isbn13(/ISBN-13\D{0,12}([\d-]{13,17})/.exec(details)?.[1]),
  };
}

/** The book this page is about, or null when it does not say it is about one. */
export function readPageBook(doc: Document): PageBook | null {
  return (
    (/(^|\.)amazon\.com$/.test(doc.location.hostname) ? fromAmazon(doc) : null) ??
    fromLabel(doc) ??
    fromOpenGraph(doc)
  );
}
