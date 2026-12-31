// The chapter as the reader reads it: which one is on screen, and how long is left of it.
import { plural } from "@drdustinedwards/site-helpers/text";

export type ReaderChapterRow = {
  id: string;
  href: string | null;
  title: string;
  minutes: number | null;
};

/** The one chapter that is the whole of the file on screen; none where the file holds several or is not a chapter. */
export function chapterAt(chapters: readonly ReaderChapterRow[], href: string | undefined) {
  if (!href) return -1;
  // By path, either side of which may start higher up: two folders may each hold a file of one name.
  const path = (h: string) => `/${h.split("#")[0].replace(/^(?:\.?\/)+/, "")}`;
  const at = path(href);
  const hits = chapters.flatMap((c, i) => {
    if (c.href === null) return [];
    const file = path(c.href);
    return at.endsWith(file) || file.endsWith(at) ? [i] : [];
  });
  return hits.length === 1 ? hits[0] : -1;
}

/** "5 minutes left in this chapter". The bar under it is the book's own. */
export function ChapterLeft({
  minutes,
  progression,
}: {
  minutes: number | null;
  progression: number;
}) {
  if (!minutes) return null;
  const left = Math.max(1, Math.ceil(minutes * (1 - progression)));
  return (
    <div className="fx-chapter-left">
      <span>{plural(left, "minute")} left in this chapter</span>
    </div>
  );
}
