// Trims what a request carries about the reader's book to the input cap: 30,000 tokens, counted as quota.ts counts them (one per
// three characters). The reader's own chapter is kept nearest their place; the oldest summaries are shortened first, then dropped, and
// the leader's notes keep a share of their own, the newest first.
import type { CompanionReading } from "./registry";

const READING_CAP_CHARS = 90_000;
const OPEN_CHAPTER_SHARE = 0.6;
const LEADER_NOTES_SHARE = 0.2;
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
  const notesCap = Math.floor(cap * LEADER_NOTES_SHARE);
  let notesRoom = notesCap;
  const leaderNotes = [...reading.leaderNotes].reverse().flatMap((note) => {
    const text = note.text.slice(0, Math.max(0, notesRoom - note.chapter.length));
    notesRoom -= note.chapter.length + text.length;
    return text ? [{ ...note, text }] : [];
  });
  leaderNotes.reverse();
  const room = cap - (open?.text.length ?? 0) - (notesCap - Math.max(0, notesRoom));

  const digests = reading.digests.map((d) => ({ ...d }));
  let total = digests.reduce((n, d) => n + size(d), 0);
  // The newest summary is never shortened or dropped: it is where the reader is, and one summary is small beside the room.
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
  return { ...reading, digests: digests.filter(Boolean), open, leaderNotes };
}
