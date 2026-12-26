// A passage kept in the reader's commonplace book on Foxing: words selected on a web page, or a Kindle highlight. They go the way
// the phone app's queued notes go (POST /sync), private to the reader.
import type { SaveNoteInput } from "@foxing/types";

export interface Quote {
  /** The note's id on Foxing: sent twice, it is one note. */
  id: string;
  quote: string;
  note?: string;
  /** Where it is from, as the commonplace book names it. */
  source: string;
}

export interface Kept {
  saved: number;
  /** On Foxing already, from an earlier time. */
  already: number;
  /** Not taken: Foxing keeps notes for a reader whose account is set up. */
  refused: number;
}

type Post = <T>(path: string, body: Record<string, unknown>) => Promise<T>;
interface Result {
  status: "applied" | "skipped";
  reason?: string;
}

const AT_ONCE = 100;
/** The most Foxing keeps of a passage, a note on it, and its source (validators/notes.ts). */
const LONGEST = { quote: 20_000, source: 500 };

export async function keepQuotes(post: Post, quotes: Quote[]): Promise<Kept> {
  const kept: Kept = { saved: 0, already: 0, refused: 0 };
  for (let from = 0; from < quotes.length; from += AT_ONCE) {
    const { results } = await post<{ results: Result[] }>("/sync", {
      ops: quotes.slice(from, from + AT_ONCE).map(({ id, quote, note, source }) => ({
        id,
        resource: "annotation",
        verb: "create",
        clientTs: Date.now(),
        payload: {
          type: "commonplace",
          bookId: null,
          visibility: "private",
          quote: quote.slice(0, LONGEST.quote),
          ...(note ? { body: note.slice(0, LONGEST.quote) } : {}),
          sourceTitle: source.slice(0, LONGEST.source),
        } satisfies Omit<SaveNoteInput, "id">,
      })),
    });
    for (const { status, reason } of results) {
      if (status === "applied") kept.saved++;
      else if (reason === "replay") kept.already++;
      else kept.refused++;
    }
  }
  return kept;
}

/** "Emma, Jane Austen": a book as a passage's source. */
export const bookSource = ({ title, author }: { title: string; author: string }) =>
  author ? `${title}, ${author}` : title;

/** An id that is the same each time for the same reader and the same words, so a highlight brought in twice is kept once. */
export async function sameId(...parts: string[]): Promise<string> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(parts.join("\u0000")),
  );
  return [...new Uint8Array(hash)]
    .slice(0, 20)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
