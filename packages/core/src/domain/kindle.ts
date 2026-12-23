// Opens a Kindle book with no DRM (MOBI, and AZW3 with its newer inner format, KF8) as the archive an EPUB would be: pages, style
// sheets, pictures, a package file and a contents list, so all that follows treats it as any EPUB. Foxing never opens one with DRM.
//
// The file is a list of records. The first describes the book, the next ones are its text, packed, and pictures come one to a record.
// Every place in the text is a byte offset, so the text is held as one character a byte (latin1) until a page is written out.
import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { decodeHTML } from "entities";
import { Parser } from "htmlparser2";
import { BookFileError, DRM, TOO_LARGE, windowed, type Zip, type ZipSource } from "./zip";

const UNREADABLE = "That file is not a readable Kindle book.";
const MAX_TEXT_BYTES = 16 * 1024 * 1024; // held whole; the Bible is about 10 MB
const NONE = 0xffffffff;
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
  "text/css": "css",
};

const latin1 = (bytes: Uint8Array) =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
/** The number at `at`; one past the end of its record is a broken file. */
const u32 = (b: Uint8Array, at: number) => {
  if (at + 4 > b.length) throw new BookFileError(UNREADABLE);
  return view(b).getUint32(at);
};
const u16 = (b: Uint8Array, at: number) => {
  if (at + 2 > b.length) throw new BookFileError(UNREADABLE);
  return view(b).getUint16(at);
};

/** Whether the file says it is a Kindle book, or one of Amazon's locked kind, which is refused here. */
export async function isKindle(source: ZipSource): Promise<boolean> {
  const head = latin1(await source.read(0, Math.min(68, source.size)));
  if (head.startsWith("\xeaDRMION")) throw new BookFileError(DRM);
  return head.slice(60) === "BOOKMOBI";
}

interface Link {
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

export async function openKindle(source: ZipSource): Promise<Zip> {
  const bytes = windowed(source, UNREADABLE);
  const total = u16(await bytes(0, 78), 76);
  const list = (await bytes(78, total * 8)).slice();
  const starts = Array.from({ length: total }, (_, i) => u32(list, i * 8));
  starts.push(source.size);
  const place = (n: number) => {
    const length = (starts[n + 1] ?? 0) - (starts[n] ?? 0);
    if (length < 0 || !(n in starts)) throw new BookFileError(UNREADABLE);
    return { offset: starts[n], length };
  };
  const record = async (n: number) => {
    const { offset, length } = place(n);
    return (await bytes(offset, length)).slice();
  };

  let head = readHead(await record(0));
  const { firstPicture, extra } = head;
  const cover = extra.get(201)?.[0];
  // A file may hold the book twice, the older kind first: the newer copy is the better one.
  const second = extra.get(121)?.[0];
  let base = 0;
  if (head.version < 8 && second && u32(second, 0) !== NONE) {
    base = u32(second, 0);
    head = readHead(await record(base));
  }

  const parts: Uint8Array[] = [];
  let size = 0;
  for (let i = 1; i <= head.textRecords; i++) {
    const packed = withoutTrailers(await record(base + i), head.trailers);
    const part = head.packing === 1 ? packed : unpack(packed);
    size += part.length;
    if (size > MAX_TEXT_BYTES) throw new BookFileError(TOO_LARGE);
    parts.push(part);
  }
  const text = Buffer.concat(parts).toString("latin1");
  const words = new TextDecoder(head.charset);
  const index = (n: number) => readIndex((i) => record(base + n + i), words);
  const contents = head.contents === NONE ? [] : contentsLinks(await index(head.contents));

  // The pictures follow the text; a page names one by its number, which counts from 1.
  const pictures = new Map<
    number,
    { name: string; type: string; offset: number; length: number }
  >();
  for (let at = firstPicture; at < total; at++) {
    const { offset, length } = place(at);
    const type = pictureType(latin1(await bytes(offset, Math.min(4, length))));
    const n = at - firstPicture + 1;
    if (type) pictures.set(n, { name: `picture-${n}.${EXTENSIONS[type]}`, type, offset, length });
  }
  const picture = (n: number) => pictures.get(n)?.name ?? "";
  const { pages, others, toc } =
    head.version >= 8
      ? newerPages(text, contents, picture, {
          flows: head.flows === NONE ? null : await record(base + head.flows),
          skeletons: await index(head.skeletons),
          fragments: head.fragments === NONE ? [] : await index(head.fragments),
        })
      : olderPages(text, contents, picture, words);
  const front = cover ? u32(cover, 0) + 1 : 0;

  const made = new Map<string, string>();
  const entries: Zip["entries"] = new Map();
  const add = (name: string, length: number, offset = 0) =>
    entries.set(name, { name, size: length, packed: length, method: 0, offset });
  const items: string[] = [];
  const item = (name: string, type: string, more = "") =>
    items.push(`<item id="i${items.length}" href="${name}" media-type="${type}"${more}/>`);

  pages.forEach((page, i) => {
    made.set(pageName(i), page);
    item(pageName(i), "application/xhtml+xml");
  });
  const spine = pages.map((_, i) => `<itemref idref="i${i}"/>`);
  for (const [name, file] of others) {
    made.set(name, file);
    item(name, name.endsWith(".css") ? "text/css" : "image/svg+xml");
  }
  for (const [n, { name, type, offset, length }] of pictures) {
    add(name, length, offset);
    item(name, type, n === front ? ' properties="cover-image"' : "");
  }
  item("toc.ncx", "application/x-dtbncx+xml");
  const field = (tag: number) =>
    escapeHtml((extra.get(tag) ?? []).map((v) => decodeHTML(words.decode(v))).join(", "));
  const utf8 = (s: string) => Buffer.from(s).toString("latin1");
  made.set(
    "toc.ncx",
    utf8(
      `<ncx><navMap>${toc.map((l) => `<navPoint><navLabel><text>${escapeHtml(l.title)}</text></navLabel><content src="${l.href}"/></navPoint>`).join("")}</navMap></ncx>`,
    ),
  );
  made.set(
    "book.opf",
    utf8(
      `<package><metadata><title>${field(503) || escapeHtml(words.decode(head.title))}</title><creator>${field(100)}</creator><language>${field(524) || "en"}</language></metadata><manifest>${items.join("")}</manifest><spine>${spine.join("")}</spine></package>`,
    ),
  );
  made.set(
    "META-INF/container.xml",
    `<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>`,
  );
  for (const [name, file] of made) add(name, file.length);

  return {
    entries,
    async *read({ name, offset, size: length }) {
      const file = made.get(name);
      yield file === undefined ? await bytes(offset, length) : Buffer.from(file, "latin1");
    },
  };
}

const pageName = (i: number) => `page-${i + 1}.xhtml`;

function pictureType(magic: string): string | null {
  if (magic.startsWith("\xff\xd8")) return "image/jpeg";
  if (magic === "\x89PNG") return "image/png";
  if (magic.startsWith("GIF")) return "image/gif";
  return magic.startsWith("BM") ? "image/bmp" : null;
}

/** The first record: how the text is packed, where the lists are, and what the book says of itself. */
function readHead(record: Uint8Array) {
  if (u16(record, 12) !== 0) throw new BookFileError(DRM);
  const packing = u16(record, 0);
  if (packing === 17480)
    throw new BookFileError("This Kindle file is packed in a way Foxing cannot open yet.");
  if ((packing !== 1 && packing !== 2) || latin1(record.subarray(16, 20)) !== "MOBI")
    throw new BookFileError(UNREADABLE);
  const length = u32(record, 20);
  const has = (at: number, none: number) => (at + 4 <= 16 + length ? u32(record, at) : none);
  const extra = new Map<number, Uint8Array[]>();
  if (has(128, 0) & 0x40) {
    let at = 16 + length;
    const fields = u32(record, at + 8);
    at += 12;
    for (let i = 0; i < fields && at + 8 <= record.length; i++) {
      const size = Math.max(8, u32(record, at + 4));
      const tag = u32(record, at);
      extra.set(tag, [...(extra.get(tag) ?? []), record.subarray(at + 8, at + size)]);
      at += size;
    }
  }
  const title = u32(record, 84);
  return {
    packing,
    textRecords: u16(record, 8),
    charset: u32(record, 28) === 65001 ? "utf-8" : "windows-1252",
    version: u32(record, 36),
    title: record.subarray(title, title + u32(record, 88)),
    firstPicture: u32(record, 108),
    trailers: has(240, 0),
    contents: has(244, NONE),
    flows: has(192, NONE),
    fragments: has(248, NONE),
    skeletons: has(252, NONE),
    extra,
  };
}

/** A text record may end in lists of its own, each with its length last, and in the bytes of a character cut in two. */
function withoutTrailers(record: Uint8Array, flags: number): Uint8Array {
  let end = record.length;
  for (let bits = flags >>> 1; bits; bits &= bits - 1) {
    let length = 0;
    for (const byte of record.subarray(Math.max(0, end - 4), end))
      length = byte & 0x80 ? byte & 0x7f : (length << 7) | byte;
    end = Math.max(0, end - length);
  }
  if (flags & 1 && end > 0) end -= (record[end - 1] & 3) + 1;
  return record.subarray(0, Math.max(0, end));
}

/** PalmDOC packing: literal bytes, a space joined to a letter, or a short copy of what came before. */
function unpack(packed: Uint8Array): Uint8Array {
  const out = new Uint8Array(65_536);
  let to = 0;
  for (let i = 0; i < packed.length && to < out.length - 12;) {
    const byte = packed[i++];
    if (byte === 0 || (byte >= 9 && byte <= 0x7f)) out[to++] = byte;
    else if (byte <= 8) for (let n = 0; n < byte; n++) out[to++] = packed[i++] ?? 0;
    else if (byte >= 0xc0) {
      out[to++] = 0x20;
      out[to++] = byte ^ 0x80;
    } else {
      const pair = ((byte << 8) | (packed[i++] ?? 0)) & 0x3fff;
      const back = pair >> 3;
      if (back === 0 || back > to) throw new BookFileError(UNREADABLE);
      for (let n = (pair & 7) + 3; n > 0; n--, to++) out[to] = out[to - back];
    }
  }
  return out.slice(0, to);
}

interface IndexEntry {
  name: string;
  /** The values under each tag; a tag's meaning is the list's own. */
  tags: Map<number, number[]>;
  label: (at: number) => string;
}

/** One of the file's lists: a record that says what its entries hold, records of entries, then records of the words they use. */
async function readIndex(
  record: (i: number) => Promise<Uint8Array>,
  words: TextDecoder,
): Promise<IndexEntry[]> {
  const head = await record(0);
  if (latin1(head.subarray(0, 4)) !== "INDX") throw new BookFileError(UNREADABLE);
  const count = u32(head, 24);
  const labels: Uint8Array[] = [];
  for (let i = 0; i < u32(head, 52); i++) labels.push(await record(1 + count + i));
  const label = (at: number) => {
    const from = labels[at >>> 16] ?? new Uint8Array();
    const [length, next] = number(from, at & 0xffff);
    return words.decode(from.subarray(next, next + length));
  };
  const tagsAt = u32(head, 4);
  const tagsEnd = tagsAt + u32(head, tagsAt + 4);
  const controlBytes = u32(head, tagsAt + 8);

  const entries: IndexEntry[] = [];
  for (let r = 1; r <= count; r++) {
    const data = await record(r);
    const offsets = u32(data, 20);
    for (let e = 0; e < u32(data, 24); e++) {
      const at = u16(data, offsets + 4 + 2 * e);
      const control = at + 1 + (data[at] ?? 0);
      const found: { tag: number; values: number; count?: number; bytes?: number }[] = [];
      let next = control + controlBytes;
      let byte = control;
      for (let t = tagsAt + 12; t + 4 <= tagsEnd; t += 4) {
        const [tag, values, mask, last] = head.subarray(t, t + 4);
        if (last & 1) {
          byte++;
          continue;
        }
        const bits = (data[byte] ?? 0) & mask;
        if (!bits) continue;
        if (bits === mask && mask & (mask - 1)) {
          const [bytes, after] = number(data, next);
          next = after;
          found.push({ tag, values, bytes });
        } else found.push({ tag, values, count: bits / (mask & -mask) });
      }
      const tags = new Map<number, number[]>();
      for (const { tag, values, count: times, bytes } of found) {
        const read: number[] = [];
        const end = next + (bytes ?? 0);
        while (times === undefined ? next < end : read.length < times * values) {
          const [value, after] = number(data, next);
          read.push(value);
          next = after;
        }
        tags.set(tag, read);
      }
      entries.push({ name: latin1(data.subarray(at + 1, control)), tags, label });
    }
  }
  return entries;
}

/** A number written seven bits to a byte, its last byte marked; and where the next thing starts. */
function number(data: Uint8Array, at: number): [value: number, next: number] {
  let value = 0;
  for (let i = at; i < at + 4 && i < data.length; i++) {
    value = (value << 7) | (data[i] & 0x7f);
    if (data[i] & 0x80) return [value, i + 1];
  }
  return [value, at + 4];
}

/** The contents list in reading order: the file keeps each level apart. */
const contentsLinks = (entries: IndexEntry[]): Link[] =>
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
function newerPages(
  text: string,
  contents: Link[],
  picture: (n: number) => string,
  lists: { flows: Uint8Array | null; skeletons: IndexEntry[]; fragments: IndexEntry[] },
): Pages {
  const { flows, skeletons, fragments } = lists;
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
    for (let left = tags.get(1)?.[0] ?? 0; left > 0; left--) {
      const piece = fragments[places.length];
      if (!piece) throw new BookFileError(UNREADABLE);
      const at = Number.parseInt(piece.name, 10) - start;
      const size = piece.tags.get(6)?.[1] ?? 0;
      page = page.slice(0, at) + parts[0].slice(next, next + size) + page.slice(at);
      next += size;
      places.push({ page: pages.length, at });
    }
    pages.push(page);
  }

  // A link names a piece and a distance into it. The tag there is given an id when it has none.
  const edits = pages.map(() => new Map<number, { end: number; put: string }>());
  const linkTo = (fragment: number, off: number): string => {
    const place = places[fragment];
    if (!place) return pageName(0);
    const page = pages[place.page];
    const at = place.at + off;
    const from = page[at] === "<" ? at : Math.max(0, page.lastIndexOf("<", at));
    const tag = /<[a-z][^>]*>/gi;
    tag.lastIndex = from;
    const found = tag.exec(page);
    if (!found || found.index <= page.search(/<body/i)) return pageName(place.page);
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
function olderPages(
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
  const pageOf = new Map<number, number>();
  const pages: string[] = [];
  let page = "";
  let hasContent = false;
  let inHead = false;
  const open: { name: string; tag: string }[] = [];
  const utf8 = (raw: string) =>
    Buffer.from(escapeHtml(decodeHTML(words.decode(Buffer.from(raw, "latin1"))))).toString(
      "latin1",
    );
  const turn = () => {
    if (hasContent)
      pages.push(
        `<html xmlns="http://www.w3.org/1999/xhtml"><head><title/></head><body>${page}${open
          .map((o) => `</${o.name}>`)
          .reverse()
          .join("")}</body></html>`,
      );
    page = open.map((o) => o.tag).join("");
    hasContent = false;
  };
  const markPlaces = (at: number) => {
    while (targets.length && targets[0] <= at) {
      pageOf.set(targets[0], pages.length);
      page += `<span id="k${targets.shift()}"></span>`;
    }
  };
  const parser = new Parser(
    {
      onopentag(name, attributes) {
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
  const linkTo = (at: number) => `${pageName(Math.min(pageOf.get(at) ?? 0, last))}#k${at}`;
  return {
    pages: pages.map((p) => p.replace(/filepos:(\d+)/g, (_, at) => linkTo(Number(at)))),
    others: new Map(),
    toc: contents.map(({ title, at }) => ({ title, href: linkTo(at) })),
  };
}
