// A chapter's plain text, read from the book's stored (cleaned) files by the pieces the chapter covers. The text is measured the same
// way the pieces were, so a chapter ends exactly where the next one starts and `upTo` cuts exactly at a saved position.
import { decodeHTML } from "entities";
import { bodyText } from "./chapter-outline";
import { storedBookReader, type BookChapterRow } from "./chapters";

export async function chapterText(
  bucket: R2Bucket,
  slug: string,
  chapter: Pick<BookChapterRow, "spans">,
  upTo?: { href: string; progression: number },
): Promise<string> {
  const read = storedBookReader(bucket, slug);
  const parts: string[] = [];
  for (const span of chapter.spans ?? []) {
    const stop = upTo && upTo.href === span.href && upTo.progression < span.to;
    const text = bodyText((await read(span.href)) ?? "");
    const to = stop ? Math.max(span.from, upTo.progression) : span.to;
    parts.push(text.slice(Math.round(span.from * text.length), Math.round(to * text.length)));
    if (stop) break;
  }
  return decodeHTML(parts.join(" ")).replace(/\s+/g, " ").trim();
}
