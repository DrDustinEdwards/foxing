// A book page's four texts as HTML (description, author note, reading order, similar books). Rendering them was about a
// quarter of the Worker's CPU while crawlers walked the books (a production CPU profile, 12-12), so the HTML is kept on the
// book row, which the page reads anyway, and rendered again only when a text or the renderer changes: no extra read.
import { render, RENDER_VERSION } from "@drdustinedwards/site-helpers/render/nomath";
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { errorMessage, logEvent } from "@dustinedwards/site-runtime/log";
import { catalogRepo, type Db } from "@foxing/core";
import { waitUntil } from "cloudflare:workers";

async function textHtml(body: string | null): Promise<string | null> {
  if (!body) return null;
  const { html } = await render({ file: "book-text", body, resolveImage: async () => null });
  return html;
}

/** Raise when textHtml's own options change, so every stored render is made again. */
const BOOK_TEXT_RENDER = 1;

/**
 * The texts as HTML: the book row's stored copy when its key still matches (Prelum's RENDER_VERSION, BOOK_TEXT_RENDER and
 * a hash of the texts), else a fresh render, stored after the response. A failed store costs only the next render.
 */
export async function renderedTexts(
  db: Db,
  bookId: string,
  page: { renderedTexts: { key: string; html: Array<string | null> } | null },
  texts: Array<string | null>,
): Promise<Array<string | null>> {
  const key = `${RENDER_VERSION}:${BOOK_TEXT_RENDER}:${await sha256Hex(JSON.stringify(texts))}`;
  if (page.renderedTexts?.key === key) return page.renderedTexts.html;
  const html = await Promise.all(texts.map(textHtml));
  waitUntil(
    catalogRepo.saveRenderedTexts(db, bookId, { key, html }).catch((error: unknown) => {
      logEvent("book_texts_store_failed", { error: errorMessage(error) }, { level: "warn" });
    }),
  );
  return html;
}
