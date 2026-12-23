// Opens a Kindle book with no DRM (MOBI, and AZW3 with its newer inner format, KF8) as the archive an EPUB would be: pages, style
// sheets, pictures, a package file and a contents list, so all that follows treats it as any EPUB. Foxing never opens one with DRM.
//
// The file is a list of records. The first describes the book, the next ones are its text, packed, and pictures come one to a record.
// Every place in the text is a byte offset, so the text is held as one character a byte (latin1) until a page is written out.
import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { decodeHTML } from "entities";
import {
  contentsLinks,
  EXTENSIONS,
  type IndexEntry,
  newerPages,
  olderPages,
  pageName,
  u16,
  u32,
  UNREADABLE,
} from "./kindle-pages";
import { BookFileError, DRM, TOO_LARGE, windowed, type Zip, type ZipSource } from "./zip";

const MAX_TEXT_BYTES = 16 * 1024 * 1024; // held whole; the Bible is about 10 MB
const NONE = 0xffffffff;

const latin1 = (bytes: Uint8Array) =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");

/** Whether the file says it is a Kindle book, or one of Amazon's locked kind, which is refused here. */
export async function isKindle(source: ZipSource): Promise<boolean> {
  const head = latin1(await source.read(0, Math.min(68, source.size)));
  if (head.startsWith("\xeaDRMION")) throw new BookFileError(DRM);
  return head.slice(60) === "BOOKMOBI";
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
