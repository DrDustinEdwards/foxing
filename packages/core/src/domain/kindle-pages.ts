// The pages of a Kindle book, from its text (kindle.ts opens the file). Every place in the text is a byte offset, so the text is held
// as one character a byte (latin1) until a page is written out.
import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { decodeHTML } from "entities";
import { textBytes, utf8ByteText } from "./byte-text";
import { Parser } from "htmlparser2";
import { BookFileError, TOO_LARGE } from "./zip";

export const UNREADABLE = "That file is not a readable Kindle book.";
// A crafted file can name the same text again and again, or open tags without end: what comes out is counted, not only what goes in.
const MAX_PAGES_BYTES = 32 * 1024 * 1024;
const MAX_DEPTH = 512;

/** Counts what has been written out, and refuses the book when it passes the limit. */
function budget() {
  let used = 0;
  return (length: number) => {
    used += length;
    if (used > MAX_PAGES_BYTES) throw new BookFileError(TOO_LARGE);
  };
}
export const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
  "text/css": "css",
};

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
/** The number at `at`; one past the end of its record is a broken file. */
export const u32 = (b: Uint8Array, at: number) => {
  if (at + 4 > b.length) throw new BookFileError(UNREADABLE);
  return view(b).getUint32(at);
};
export const u16 = (b: Uint8Array, at: number) => {
  if (at + 2 > b.length) throw new BookFileError(UNREADABLE);
  return view(b).getUint16(at);
};

export interface Link {
  title: string;
  at: number;
  fragment?: number;
  depth: number;
}
interface Pages {
  /** Each page of the book, in order, one character a byte. */
  pages: string[];
  /** Style sheets and drawings, by name. */
  others: Map<string, string>;
  toc: { title: string; href: string }[];
}

export interface IndexEntry {
  name: string;
  /** The values under each tag; a tag's meaning is the list's own. */
  tags: Map<number, number[]>;
  label: (at: number) => string;
}

export const pageName = (i: number) => `page-${i + 1}.xhtml`;

/** The contents list in reading order: the file keeps each level apart. */
export const contentsLinks = (entries: IndexEntry[]): Link[] =>
  entries
    .map(({ tags, label }) => ({
      title: label(tags.get(3)?.[0] ?? 0),
      at: tags.get(6)?.[1] ?? tags.get(1)?.[0] ?? 0,
      fragment: tags.get(6)?.[0],
      depth: tags.get(4)?.[0] ?? 0,
      order: tags.get(1)?.[0] ?? 0,
    }))
    .sort((a, b) => a.order - b.order || a.depth - b.depth);

/**
 * KF8: each page is a frame and the pieces that go in it, one after another in the text. The older words for a place in it, a picture
 * and a style sheet (kindle:pos, kindle:embed and kindle:flow, their numbers in base 32) become links and file names.
 */
export function newerPages(
  text: string,
  contents: Link[],
  picture: (n: number) => string,
  lists: { flows: Uint8Array | null; skeletons: IndexEntry[]; fragments: IndexEntry[] },
): Pages {
  const { flows, skeletons, fragments } = lists;
  const wrote = budget();
  // Each part is two numbers after the count, so a count the record cannot hold is a broken file.
  if (flows && u32(flows, 8) > (flows.length - 12) / 8) throw new BookFileError(UNREADABLE);
  const parts = flows
    ? Array.from({ length: u32(flows, 8) }, (_, i) =>
        text.slice(u32(flows, 12 + 8 * i), u32(flows, 16 + 8 * i)),
      )
    : [text];
  const pages: string[] = [];
  const places: { page: number; at: number }[] = []; // where each piece begins
  for (const { tags } of skeletons) {
    const [start = 0, length = 0] = tags.get(6) ?? [];
    let next = start + length;
    let page = parts[0].slice(start, next);
    wrote(page.length);
    for (let left = tags.get(1)?.[0] ?? 0; left > 0; left--) {
      const piece = fragments[places.length];
      if (!piece) throw new BookFileError(UNREADABLE);
      const at = Number.parseInt(piece.name, 10) - start;
      const size = piece.tags.get(6)?.[1] ?? 0;
      const put = parts[0].slice(next, next + size);
      wrote(put.length);
      page = page.slice(0, at) + put + page.slice(at);
      next += size;
      places.push({ page: pages.length, at });
    }
    pages.push(page);
  }

  // A link names a piece and a distance into it. The tag there is given an id when it has none.
  const edits = pages.map(() => new Map<number, { end: number; put: string }>());
  const bodies = pages.map((page) => page.search(/<body/i));
  const linkTo = (fragment: number, off: number): string => {
    const place = places[fragment];
    if (!place) return pageName(0);
    const page = pages[place.page];
    const at = place.at + off;
    const from = page[at] === "<" ? at : Math.max(0, page.lastIndexOf("<", at));
    const tag = /<[a-z][^<>]*>/gi;
    tag.lastIndex = from;
    const found = tag.exec(page);
    if (!found || found.index <= bodies[place.page]) return pageName(place.page);
    const own = /\sid\s*=\s*["']([^"']+)["']/i.exec(found[0])?.[1];
    if (own) return `${pageName(place.page)}#${own}`;
    const end = found.index + /^<[^\s/>]+/.exec(found[0])![0].length;
    edits[place.page].set(end, { end, put: ` id="k${end}"` });
    return `${pageName(place.page)}#k${end}`;
  };
  const others = new Map<string, string>();
  const named = (file: string) =>
    file
      .replace(/kindle:embed:([0-9a-v]+)(?:\?mime=[\w/+.-]+)?/gi, (_, n) =>
        picture(Number.parseInt(n, 32)),
      )
      .replace(/kindle:flow:([0-9a-v]+)\?mime=([\w/+.-]+)/gi, (_, n, type) => {
        const flow = Number.parseInt(n, 32);
        const name = `part-${flow}.${EXTENSIONS[type] ?? "txt"}`;
        if (!others.has(name) && EXTENSIONS[type]) {
          others.set(name, "");
          wrote(parts[flow]?.length ?? 0);
          others.set(name, named(parts[flow] ?? ""));
        }
        return name;
      });
  pages.forEach((page, i) => {
    for (const link of page.matchAll(/kindle:pos:fid:([0-9a-v]+):off:([0-9a-v]+)/gi)) {
      const put = linkTo(Number.parseInt(link[1], 32), Number.parseInt(link[2], 32));
      edits[i].set(link.index, { end: link.index + link[0].length, put });
    }
  });
  const toc = contents.map(({ title, fragment, at }) => ({
    title,
    href: linkTo(fragment ?? 0, at),
  }));
  return {
    pages: pages.map((page, i) => {
      let out = "";
      let from = 0;
      for (const [at, { end, put }] of [...edits[i]].sort((a, b) => a[0] - b[0])) {
        out += page.slice(from, at) + put;
        from = end;
      }
      return named(out + page.slice(from));
    }),
    others,
    toc,
  };
}

const EMPTY = new Set(["br", "hr", "img", "col", "wbr"]);
const FRAME = new Set(["html", "body", "guide", "reference"]);

/**
 * The older kind is one long HTML page, cut where it says a page breaks. A link names a byte of the text, a picture its number, and a
 * paragraph's height and width mean the space above it and its indent.
 */
export function olderPages(
  text: string,
  contents: Link[],
  picture: (n: number) => string,
  words: TextDecoder,
): Pages {
  const targets = [
    ...new Set([
      ...contents.map((l) => l.at),
      ...[...text.matchAll(/\sfilepos=["']?(\d+)/gi)].map((m) => Number(m[1])),
    ]),
  ].sort((a, b) => a - b);
  const pageAt = new Map<number, number>();
  const wrote = budget();
  let next = 0; // the first target not yet placed
  let depth = 0;
  const pages: string[] = [];
  let page = "";
  let hasContent = false;
  let inHead = false;
  const open: { name: string; tag: string }[] = [];
  const utf8 = (raw: string) => utf8ByteText(escapeHtml(decodeHTML(words.decode(textBytes(raw)))));
  const turn = () => {
    if (hasContent)
      pages.push(
        `<html xmlns="http://www.w3.org/1999/xhtml"><head><title/></head><body>${page}${open
          .map((o) => `</${o.name}>`)
          .reverse()
          .join("")}</body></html>`,
      );
    page = open.map((o) => o.tag).join("");
    wrote(page.length); // every page opens again what was open at the break
    hasContent = false;
  };
  const markPlaces = (at: number) => {
    for (; next < targets.length && targets[next] <= at; next++) {
      pageAt.set(targets[next], pages.length);
      page += `<span id="k${targets[next]}"></span>`;
    }
  };
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        if (++depth > MAX_DEPTH) throw new BookFileError(UNREADABLE);
        if (name === "head") inHead = true;
        if (inHead || FRAME.has(name)) return;
        if (name === "mbp:pagebreak") return turn();
        markPlaces(parser.startIndex);
        let tag = `<${name}`;
        const style: string[] = attributes.style ? [attributes.style] : [];
        for (const [key, value] of Object.entries(attributes)) {
          const block = name === "p" || name === "div" || name === "blockquote";
          if (key === "filepos") tag += ` href="filepos:${Number(value)}"`;
          else if (key === "recindex") tag += ` src="${picture(Number(value))}"`;
          else if (block && key === "height") style.push(`margin-top:${value}`);
          else if (block && key === "width") style.push(`text-indent:${value}`);
          else if (block && key === "align") style.push(`text-align:${value}`);
          else if (key !== "style" && /^[a-z][\w-]*$/.test(key)) tag += ` ${key}="${utf8(value)}"`;
        }
        if (style.length) tag += ` style="${utf8(style.join(";"))}"`;
        if (EMPTY.has(name)) page += `${tag}/>`;
        else if (/^[a-z][a-z0-9]*$/.test(name)) {
          page += `${tag}>`;
          open.push({ name, tag: `${tag.replace(/ id="[^"]*"/, "")}>` });
        }
        if (name === "img") hasContent = true;
      },
      onclosetag(name) {
        depth--;
        if (name === "head") inHead = false;
        else if (open.at(-1)?.name === name) {
          open.pop();
          page += `</${name}>`;
        }
      },
      ontext(raw) {
        if (inHead) return;
        if (raw.trim()) {
          markPlaces(parser.startIndex);
          hasContent = true;
        }
        page += utf8(raw);
      },
    },
    { decodeEntities: false },
  );
  parser.end(text);
  markPlaces(Number.POSITIVE_INFINITY);
  turn();
  const last = Math.max(0, pages.length - 1);
  const linkTo = (at: number) => `${pageName(Math.min(pageAt.get(at) ?? 0, last))}#k${at}`;
  return {
    pages: pages.map((p) => p.replace(/filepos:(\d+)/g, (_, at) => linkTo(Number(at)))),
    others: new Map(),
    toc: contents.map(({ title, at }) => ({ title, href: linkTo(at) })),
  };
}
