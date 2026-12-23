// Trims what a request carries about the reader's book to the input cap: 30,000 tokens, counted as quota.ts counts them (one per
// three characters). The reader's own chapter is kept nearest their place; the oldest summaries are shortened first, then dropped.
import type { CompanionReading } from "./registry";

export const READING_CAP_CHARS = 90_000;
const OPEN_CHAPTER_SHARE = 0.6;
/** How much chapter text one request carries in full. */
export const OPEN_CAP_CHARS = Math.floor(READING_CAP_CHARS * OPEN_CHAPTER_SHARE);

type Digest = CompanionReading["digests"][number];

const size = (d: Digest) =>
  d.title.length +
  d.summary.length +
  d.characters.reduce((n, c) => n + c.name.length + c.description.length, 0);

function firstSentence(text: string): string {
  const end = text.search(/[.!?](\s|$)/);
  return end < 0 ? text : text.slice(0, end + 1);
}

export function fitReading(reading: CompanionReading, cap = READING_CAP_CHARS): CompanionReading {
  let open = reading.open;
  const openCap = Math.floor(cap * OPEN_CHAPTER_SHARE);
  if (open && open.text.length > openCap) {
    // The end of the text is where the reader is; the start of a long chapter goes first.
    open = { title: open.title, text: `[…] ${open.text.slice(-openCap)}` };
  }
  const notes = reading.leaderNotes.reduce((n, l) => n + l.chapter.length + l.text.length, 0);
  const room = cap - (open?.text.length ?? 0) - notes;

  const digests = reading.digests.map((d) => ({ ...d }));
  let total = digests.reduce((n, d) => n + size(d), 0);
  const shorten = (change: (d: Digest) => Digest | null) => {
    for (let i = 0; i < digests.length - 1 && total > room; i++) {
      const before = digests[i];
      if (!before) continue;
      const after = change(before);
      total -= size(before) - (after ? size(after) : 0);
      digests[i] = after as Digest;
    }
  };
  shorten((d) => ({ ...d, characters: [] }));
  shorten((d) => ({ ...d, summary: firstSentence(d.summary) }));
  shorten(() => null);
  return { ...reading, digests: digests.filter(Boolean), open };
}
