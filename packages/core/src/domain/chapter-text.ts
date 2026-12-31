// A chapter's plain text, read from the book's stored (cleaned) files by the pieces the chapter covers. The text is measured the same
// way the pieces were, so a chapter ends exactly where the next one starts and `upTo` cuts exactly at a saved position.
import { hrefKey } from "./chapter-position";
import { bookFileText } from "./epub-chapters";
import type { ReadBookFile } from "./epub-package";
import type { BookChapterRow } from "./chapters";

export async function chapterText(
  read: ReadBookFile,
  chapter: Pick<BookChapterRow, "spans">,
  { upTo, paragraphs }: { upTo?: { href: string; progression: number }; paragraphs?: boolean } = {},
): Promise<string> {
  const parts: string[] = [];
  for (const span of chapter.spans ?? []) {
    const stop = upTo && hrefKey(upTo.href) === hrefKey(span.href) && upTo.progression < span.to;
    const text = bookFileText((await read(span.href)) ?? "");
    const to = stop ? Math.max(span.from, upTo.progression) : span.to;
    parts.push(text.slice(Math.round(span.from * text.length), Math.round(to * text.length)));
    if (stop) break;
  }
  const text = parts
    .join(" ")
    .replace(/[^\S\n]+/g, " ")
    .trim();
  return text.replace(/\s*\n\s*/g, paragraphs ? "\n\n" : " ");
}
