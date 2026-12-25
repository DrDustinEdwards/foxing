// Extracts chapter text from the EPUB in JS, since Readium exposes none: jszip opens the archive once per opening and chapter HTML is tag-stripped.

import { decodeHTML } from "entities/decode";
import { File } from "expo-file-system";
import JSZip from "jszip";

import { bookFileOnPhone } from "@/lib/book-file";
import { normalizeHref } from "./chapter-start";

interface OpenedEpub {
  zip: JSZip;
  /** The chapters' paths in the archive, in reading order. */
  spine: string[];
}

/** The unpacked archive of the book last read from, and no other: each is the size of its book. */
let open: { bookKey: string; epub: Promise<OpenedEpub> } | null = null;

/** Drops the unpacked book: its file may have changed, or its reader signed out. */
export function forgetBook(): void {
  open = null;
}

const attribute = (tag: string, name: string) => {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]+)"|'([^']+)')`, "i").exec(tag);
  const value = found?.[1] ?? found?.[2];
  // An attribute is XML text: a path with an ampersand in it is written `&amp;`.
  return value === undefined ? undefined : decodeHTML(value);
};

/** Every `<name ...>` tag's attributes, whatever prefix the file gives the name. */
const tags = (xml: string, name: string) =>
  Array.from(xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}\\s+([^>]+)>`, "gi")), (m) => m[1]!);

async function unpack(bookKey: string): Promise<OpenedEpub> {
  // The reader has already fetched the file; this reads that same copy and asks the server nothing. As bytes: a book can be
  // 40 MB, and as base64 text it would be held a third larger, and twice.
  const zip = await JSZip.loadAsync(await new File(bookFileOnPhone(bookKey)).arrayBuffer());
  const text = async (path: string | undefined) => {
    const file = path ? zip.file(path) : null;
    if (!file) throw new Error(`The book has no ${path ?? "package file"}.`);
    return file.async("text");
  };
  // container.xml names the package file; its path varies by publisher, and the hrefs in it are relative to it.
  const container = await text("META-INF/container.xml");
  const opfPath = tags(container, "rootfile").map((tag) => attribute(tag, "full-path"))[0];
  const opf = await text(opfPath);
  const root = opfPath!.slice(0, opfPath!.lastIndexOf("/") + 1);
  const files = new Map<string, string>();
  for (const tag of tags(opf, "item")) {
    const id = attribute(tag, "id");
    const href = attribute(tag, "href");
    if (id && href) files.set(id, normalizeHref(href.startsWith("/") ? href : root + href));
  }
  const spine = tags(opf, "itemref").flatMap(
    (tag) => files.get(attribute(tag, "idref") ?? "") ?? [],
  );
  if (spine.length === 0) throw new Error("The book lists no chapters.");
  return { zip, spine };
}

// Block-level elements end with a newline so paragraph boundaries survive for the sentence splitter.
export function epubHtmlToText(html: string): string {
  return decodeHTML(
    html
      .replace(/<(head|script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
      // A line break in the file is only a space on the page; the ones added next are the page's own.
      .replace(/\s+/g, " ")
      .replace(/<\/(p|div|li|h[1-6]|blockquote|pre|tr)>|<br\s*\/?>/gi, "$&\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \u00a0]+/g, " ")
    .replace(/\n +/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A chapter's words; empty when the book has no such file. */
export async function getChapterText(bookKey: string, href: string): Promise<string> {
  if (open?.bookKey !== bookKey) {
    const opening = { bookKey, epub: unpack(bookKey) };
    open = opening;
    opening.epub.catch(() => {
      if (open === opening) open = null;
    });
  }
  const { zip, spine } = await open!.epub;
  const wanted = normalizeHref(href);
  const path = spine.find(
    (at) => at === wanted || at.endsWith(`/${wanted}`) || wanted.endsWith(`/${at}`),
  );
  const file = zip.file(path ?? wanted);
  return file ? epubHtmlToText(await file.async("text")) : "";
}
