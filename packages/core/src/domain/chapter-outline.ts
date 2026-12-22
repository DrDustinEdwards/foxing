// A book's chapters, worked out from its contents list and the text of its files, and where a reading position falls among them.
// A chapter starts at its contents entry and runs to the next one, so it can cover part of a file or several files; `spans` lists the
// pieces in reading order. A file the contents never names belongs to the chapter before it.
import type { ChapterSpan } from "../schema";
import type { ContentsEntry } from "./epub-contents";
import { stripToText } from "./epub-explode";

export interface ChapterOutline {
  title: string;
  href: string;
  fragment: string | null;
  /** Where the chapter starts inside its file, by text length. */
  startProgression: number;
  isBody: boolean;
  spans: ChapterSpan[];
}

/** A reading-order file and its markup. */
export interface OutlineFile {
  href: string;
  markup: string;
}

/** A position counts as the end of its chapter from here on. */
export const FINISHED_AT = 0.95;

const BODY_MIN_WORDS = 50;

// Front and back matter by its usual titles. A part heading has no title of its own to go by; it is caught by its length.
const NOT_BODY =
  /^(?:(?:the )?(?:half[- ]?)?title ?page|half[- ]?title|title|cover|imprint|colophon|copyright(?: page| notice)?|uncopyright|dedication|epigraph|(?:table of )?contents|list of (?:illustrations|figures|plates|maps|tables)|illustrations|(?:end|foot)?notes|index|bibliography|also by .*|about the (?:author|publisher)|transcriber['’]?s notes?|(?:the )?(?:full )?project gutenberg.*)$/i;

export function bodyText(markup: string): string {
  const body = markup.search(/<body[\s>]/i);
  return stripToText(body < 0 ? markup : markup.slice(body));
}

/** How far into the file's text the element with this id (or anchor name) starts, 0 to 1; 0 when the file has no such element. */
function anchorProgression(markup: string, fragment: string, length: number): number {
  const escaped = fragment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const at = markup.search(new RegExp(`<[^>]*\\s(?:id|name)\\s*=\\s*["']${escaped}["']`, "i"));
  const body = markup.search(/<body[\s>]/i);
  if (at < 0 || at < body || length === 0) return 0;
  return Math.min(1, stripToText(markup.slice(Math.max(body, 0), at)).length / length);
}

export function outlineChapters(contents: ContentsEntry[], files: OutlineFile[]): ChapterOutline[] {
  const texts = files.map((f) => bodyText(f.markup));
  const fileIndex = new Map(files.map((f, i) => [f.href, i]));

  const seen = new Set<string>();
  const starts = contents
    .flatMap((entry, order) => {
      const file = fileIndex.get(entry.href);
      const key = `${entry.href}#${entry.fragment ?? ""}`;
      if (file === undefined || seen.has(key)) return [];
      seen.add(key);
      const at = entry.fragment
        ? anchorProgression(files[file].markup, entry.fragment, texts[file].length)
        : 0;
      return [{ ...entry, file, at, order }];
    })
    .sort((a, b) => a.file - b.file || a.at - b.at || a.order - b.order);
  if (starts.length === 0) {
    return files.map((f, i) => ({
      title: `Section ${i + 1}`,
      href: f.href,
      fragment: null,
      startProgression: 0,
      isBody: true,
      spans: [{ href: f.href, from: 0, to: 1, weight: 1 }],
    }));
  }

  return starts.map((start, i) => {
    const next = starts[i + 1] ?? { file: files.length, at: 0 };
    // Files before the first contents entry (a cover, a title page) open the first chapter.
    const first = i === 0 ? { file: 0, at: 0 } : start;
    const pieces: (ChapterSpan & { chars: number })[] = [];
    for (let f = first.file; f <= next.file && f < files.length; f++) {
      const from = f === first.file ? first.at : 0;
      const to = f === next.file ? next.at : 1;
      if (to > from)
        pieces.push({
          href: files[f].href,
          from,
          to,
          weight: 0,
          chars: texts[f].length * (to - from),
        });
    }
    const chars = pieces.reduce((sum, p) => sum + p.chars, 0);
    const words = pieces.reduce((sum, p) => {
      const text = texts[fileIndex.get(p.href)!];
      const piece = text.slice(Math.round(p.from * text.length), Math.round(p.to * text.length));
      return sum + (piece.match(/\S+/g)?.length ?? 0);
    }, 0);
    return {
      title: start.title,
      href: start.href,
      fragment: start.fragment,
      startProgression: start.at,
      isBody: words >= BODY_MIN_WORDS && !NOT_BODY.test(start.title.trim()),
      spans: pieces.map(({ chars: c, ...span }) => ({
        ...span,
        weight: chars > 0 ? c / chars : 1 / pieces.length,
      })),
    };
  });
}

/** A locator's href as the archive path the chapters use: no origin, no reader-assets prefix, no anchor. */
export function archiveHref(href: string, slug?: string): string {
  let path = href.replace(/[?#].*$/, "").replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "");
  if (slug && path.includes(`/${slug}/`))
    path = path.slice(path.indexOf(`/${slug}/`) + slug.length + 2);
  try {
    path = decodeURIComponent(path);
  } catch {
    // a stray percent sign: use the path as written
  }
  return path.replace(/^\/+/, "");
}

/**
 * The chapter a position (file and progression inside it) falls in, and how far through that chapter it is, 0 to 1.
 * Null when the file is in no chapter. A chapter with no text of its own (a part heading at the same place as its first
 * chapter) is never the answer.
 */
export function chapterAt<T extends { spans: ChapterSpan[] | null }>(
  chapters: T[],
  href: string,
  progression: number,
): { chapter: T; through: number } | null {
  const p = Math.min(1, Math.max(0, progression));
  for (const chapter of chapters) {
    let before = 0;
    for (const span of chapter.spans ?? []) {
      if (span.href === href && p >= span.from && (p < span.to || (p === 1 && span.to === 1))) {
        const through = before + (span.weight * (p - span.from)) / (span.to - span.from);
        return { chapter, through: Math.min(1, through) };
      }
      before += span.weight;
    }
  }
  return null;
}
