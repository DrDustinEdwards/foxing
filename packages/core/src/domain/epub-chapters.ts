// A book's chapters, worked out from its own contents list: the EPUB 3 nav, else the EPUB 2 NCX, else one chapter per file.
import { Parser } from "htmlparser2";
import { fileFinder } from "./chapter-position";
import {
  contentsFromNav,
  contentsFromNcx,
  localName,
  readPackage,
  sectionTitle,
  type ContentsEntry,
  type EpubPackage,
  type ReadBookFile,
} from "./epub-package";
import { normalizeText } from "./text";

/** A chapter before it is stored: BookChapter without its id, status and version. */
interface ExtractedChapter {
  title: string;
  /** The file's path in the book, as in the manifest's reading order. */
  href: string;
  fragment: string | null;
  /** Where the chapter starts inside its file by text length, 0 to 1. */
  startProgression: number;
  isBody: boolean;
}

export interface ExtractedChapters {
  /** In reading order; no two start at the same place. */
  chapters: ExtractedChapter[];
  /** The files in reading order, and the length of each one's text: chapterSpans turns the three into the pieces each chapter covers. */
  readingOrder: string[];
  lengths: number[];
  source: "nav" | "ncx" | "spine";
}

const BODY_WORDS = 50;
const READS_AT_ONCE = 6;

// Titles that are never a body chapter, as normalizeText writes them.
const MATTER = new Set(
  `cover|cover page|title page|titlepage|half title|half title page|halftitle|halftitlepage|imprint|copyright|copyright page|uncopyright
colophon|dedication|contents|table of contents|notes|endnotes|footnotes`.split(/[|\n]/),
);
const PART = /^(?:part|book|volume|vol|act)\b|^(?:the )?\p{L}+ (?:part|book|volume|act)$/u;
const CHAPTER = /^(?:chapter|ch)\b/;
const NUMBERED = /^(?:\d+|[ivxlcdm]+)\b/;
const BARE_NUMBER = /^(?:\d+|[ivxlcdm]+)$/;
// "Canto IV", "Letter 12", "Stave Two": a numbered run under one name is a run of chapters, unless the name says it is a section.
const SERIES = /^(\p{L}+) (?:\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\b/u;
const SECTION_NAMES = new Set(["section", "sec", "part", "page"]);

function isSeries(titles: string[]): boolean {
  if (titles.length < 2) return false;
  const name = SERIES.exec(titles[0])?.[1];
  return !!name && !SECTION_NAMES.has(name) && titles.every((t) => SERIES.exec(t)?.[1] === name);
}
// Scripts written without spaces count one word a character.
const WORD =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|[\p{L}\p{N}\p{M}'’]+/gu;

const GUTENBERG_LICENSE = /project gutenberg\S* license$/i;

const isMatter = (title: string) =>
  MATTER.has(normalizeText(title)) || GUTENBERG_LICENSE.test(title.trim());

// Elements that sit inside a line of text; the end of any other one is a break between words.
const INLINE = new Set(
  "a abbr b bdi bdo big cite code del dfn em font i ins kbd mark q rp rt ruby s samp small span strong sub sup tt u var wbr".split(
    " ",
  ),
);

interface Measured {
  text: string;
  length: number;
  words: number;
  heading: string | null;
  /** The text before each anchor asked for. */
  anchors: Map<string, { chars: number; words: number }>;
}

/** Reads a file's text once: how long it is, its first heading, and how much text comes before each anchor. */
function measure(source: string, wanted: ReadonlySet<string>): Measured {
  let text = "";
  let hidden = 0;
  let headingTag: string | null = null;
  let headingStart = 0;
  let heading: string | null = null;
  const at = new Map<string, number>();
  const isHidden = (tag: string) => tag === "head" || tag === "script" || tag === "style";
  const parser = new Parser(
    {
      onopentag(name, attrs) {
        const tag = localName(name);
        if (isHidden(tag)) hidden++;
        for (const id of [attrs["id"], attrs["xml:id"], tag === "a" ? attrs["name"] : undefined])
          if (id && wanted.has(id) && !at.has(id)) at.set(id, text.length);
        if (!heading && !headingTag && /^h[1-6]$/.test(tag)) {
          headingTag = tag;
          headingStart = text.length;
        }
      },
      ontext(chunk) {
        if (hidden) return;
        const flat = chunk.replace(/\s+/g, " ");
        text +=
          flat.startsWith(" ") && (!text || /\s$/.test(text.slice(-1))) ? flat.slice(1) : flat;
      },
      onclosetag(name) {
        const tag = localName(name);
        if (isHidden(tag)) hidden--;
        // The end of a paragraph, a heading or a line separates the words on either side of it, with a line break in place of the space.
        if (!hidden && !INLINE.has(tag) && text)
          text = `${/\s$/.test(text.slice(-1)) ? text.slice(0, -1) : text}\n`;
        if (tag === headingTag) {
          heading = text.slice(headingStart).replace(/\s+/g, " ").trim() || null;
          headingTag = null;
        }
      },
    },
    { xmlMode: true, decodeEntities: true },
  );
  parser.end(source);

  const count = (from: number, to: number) => text.slice(from, to).match(WORD)?.length ?? 0;
  const anchors: Measured["anchors"] = new Map();
  let chars = 0;
  let words = 0;
  for (const [id, offset] of at) {
    words += count(chars, offset);
    chars = offset;
    anchors.set(id, { chars, words });
  }
  return { text, length: text.length, words: words + count(chars, text.length), heading, anchors };
}

/** A file's text as its chapters' places are measured in: `startProgression` 0.5 is half way through this string. */
export function bookFileText(source: string): string {
  return measure(source, new Set()).text;
}

/** A contents entry with its place in the book; `file` is -1 when it has none. */
interface Placed extends ExtractedChapter {
  depth: number;
  file: number;
  /** Words of the book before it. */
  wordsBefore: number;
  /** A part or the book's own title: it holds chapters and is not one. */
  holder: boolean;
}

interface Book {
  spine: EpubPackage["spine"];
  /** Without each file's text: a whole book's would be held at once. */
  files: (Omit<Measured, "text"> | null)[];
  /** Words before each spine file; a file outside the reading order counts none. */
  wordsBefore: number[];
}

function place(book: Book, entries: ContentsEntry[]): Placed[] {
  const find = fileFinder(book.spine.map((s) => s.href));
  return entries.map(({ title, href, fragment, depth }) => {
    const found = href === null ? -1 : find(href);
    const measured = book.files[found] ?? null;
    const anchor = fragment === null ? undefined : measured?.anchors.get(fragment);
    return {
      title,
      href: book.spine[found]?.href ?? "",
      fragment: anchor ? fragment : null, // an anchor the file does not have is the file's start
      startProgression: anchor && measured?.length ? anchor.chars / measured.length : 0,
      isBody: false,
      depth,
      file: measured ? found : -1,
      wordsBefore: (book.wordsBefore[found] ?? 0) + (anchor?.words ?? 0),
      holder: false,
    };
  });
}

/** Whether the entries inside `entry` are sections of one chapter, rather than chapters of a part. */
function holdsSections(entry: Placed, inner: Placed[], total: number): boolean {
  const title = normalizeText(entry.title);
  const innerTitles = inner.map((e) => normalizeText(e.title));
  if (CHAPTER.test(title)) return true;
  if (entry.holder || innerTitles.some((t) => CHAPTER.test(t)) || isSeries(innerTitles))
    return false;
  if (inner.length * 2 > total) return false; // most of the contents: the book's title
  if (NUMBERED.test(title) && innerTitles.every((t) => BARE_NUMBER.test(t))) return true;
  const first = inner[0];
  return first.file === entry.file && first.wordsBefore - entry.wordsBefore >= BODY_WORDS;
}

/** Flattens the contents to parts and chapters, leaving out the sections inside a chapter. */
function flatten(entries: Placed[]): Placed[] {
  const out: Placed[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    let end = i + 1;
    while (end < entries.length && entries[end].depth > entry.depth) end++;
    const inner = entries.slice(i + 1, end);
    if (inner.length === 0 || entry.file < 0) {
      out.push(entry);
      continue;
    }
    const holder = PART.test(normalizeText(entry.title));
    if (holdsSections({ ...entry, holder }, inner, entries.length)) {
      out.push(entry);
      i = end - 1;
    } else {
      out.push({ ...entry, holder: holder || inner.length * 2 > entries.length });
    }
  }
  return out;
}

/** Of two entries that start at the same place, the one inside the other, or the one that is not a part or front matter. */
function better(kept: Placed, next: Placed): Placed {
  const heading = (e: Placed) => isMatter(e.title) || PART.test(normalizeText(e.title));
  return next.depth > kept.depth || (heading(kept) && !heading(next)) ? next : kept;
}

function toChapters(book: Book, entries: ContentsEntry[]): ExtractedChapter[] {
  const sorted = flatten(place(book, entries))
    .filter((e) => e.file >= 0)
    .sort((a, b) => a.file - b.file || a.startProgression - b.startProgression);
  const kept: Placed[] = [];
  for (const entry of sorted) {
    const last = kept.at(-1);
    if (last?.file === entry.file && last.startProgression === entry.startProgression)
      kept[kept.length - 1] = better(last, entry);
    else kept.push(entry);
  }

  const totalWords = book.wordsBefore.at(-1) ?? 0;
  const byTitle = kept.map((e) => !e.holder && !isMatter(e.title));
  const isBody = kept.map((e, i) => {
    const words = (kept[i + 1]?.wordsBefore ?? totalWords) - e.wordsBefore;
    return byTitle[i] && (words >= BODY_WORDS || CHAPTER.test(normalizeText(e.title)));
  });
  // A book of pictures has no chapter of 50 words; then the titles alone decide.
  const body = isBody.includes(true) ? isBody : byTitle;
  return kept.map(({ title, href, fragment, startProgression }, i) => ({
    title,
    href,
    fragment,
    startProgression,
    isBody: body[i],
  }));
}

/** Works out a book's chapters. `read` is asked for a few files at a time. Throws when the book has no readable package file. */
export async function extractChapters(read: ReadBookFile): Promise<ExtractedChapters> {
  const { spine, navHref, ncxHref } = await readPackage(read);
  const contents = [
    { source: "nav" as const, entries: await contentsFromNav(read, navHref) },
    { source: "ncx" as const, entries: await contentsFromNcx(read, ncxHref) },
  ];
  const wanted = new Set(contents.flatMap((c) => c.entries.flatMap((e) => e.fragment ?? [])));

  const book: Book = { spine, files: [], wordsBefore: [0] };
  // Six files at a time: a Worker keeps six connections open, and a long book is several hundred files.
  for (let i = 0; i < spine.length; i += READS_AT_ONCE) {
    const group = spine.slice(i, i + READS_AT_ONCE);
    const sources = await Promise.all(group.map((s) => read(s.href)));
    for (const [j, source] of sources.entries()) {
      const measured = source === null ? null : { ...measure(source, wanted), text: undefined };
      book.files.push(measured);
      book.wordsBefore.push(
        (book.wordsBefore.at(-1) ?? 0) + (group[j].linear ? (measured?.words ?? 0) : 0),
      );
    }
  }
  const readingOrder = spine.filter((s) => s.linear).map((s) => s.href);
  const lengths = spine.flatMap((s, i) => (s.linear ? [book.files[i]?.length ?? 0] : []));

  for (const { source, entries } of contents) {
    const chapters = toChapters(book, entries);
    // A list of only a cover and a title page is no contents.
    if (chapters.some((c) => c.isBody)) return { chapters, readingOrder, lengths, source };
  }
  const perFile = spine.flatMap(({ href, linear }, i) =>
    linear ? [{ href, title: book.files[i]?.heading ?? null }] : [],
  );
  const entries = perFile.map(({ href, title }, i) => ({
    title: title ?? sectionTitle(i),
    href,
    fragment: null,
    depth: 1,
  }));
  return { chapters: toChapters(book, entries), readingOrder, lengths, source: "spine" };
}
