// The reader view talks to Foxing's API. For a book kept on this computer the same calls are answered here, from the local shelf, so
// the view runs as it does on foxing.app and nothing about the book is sent anywhere. The one call passed on is the dictionary's,
// which sends the word alone.
import type { BookNotes, ReadNote, SaveNoteInput, SaveNoteResult } from "@foxing/types";
import type { Locator } from "~/lib/reader/locator";
import { deleteNote, getNote, listNotes, putNote, updateBook } from "./books";

/** Where Foxing is: foxing.app, or a local copy in a development build. */
export const FOXING: string = import.meta.env.VITE_FOXING_ORIGIN ?? "https://foxing.app";

const answer = (body: unknown, status = 200) => Response.json(body, { status });
const missing = () =>
  answer({ status: 404, code: "not_found", detail: "This is no longer on your shelf." }, 404);

function noteFrom(input: SaveNoteInput, kept: ReadNote | null): ReadNote {
  const now = Date.now();
  return {
    id: input.id,
    type: input.type,
    bookId: input.bookId,
    readId: null,
    chapterId: null,
    locator: input.locator ?? null,
    quote: input.quote ?? null,
    body: input.body ?? null,
    color: input.color ?? null,
    visibility: "private",
    parentId: null,
    isPinned: false,
    containsSpoilers: false,
    author: null,
    likeCount: 0,
    likedByMe: false,
    replyCount: 0,
    createdAt: kept?.createdAt ?? now,
    updatedAt: now,
  };
}

type Route = (match: string[], body: unknown) => Promise<Response>;

const saved = (note: ReadNote) => answer({ note, keptPrivate: null } satisfies SaveNoteResult);

const routes: [method: string, path: RegExp, run: Route][] = [
  [
    "GET",
    /^\/books\/([^/]+)\/notes$/,
    async ([bookId]) =>
      answer({
        mine: await listNotes(bookId),
        leader: [],
        group: [],
        friends: [],
        talk: null,
        popular: [],
        nextCursor: null,
      } satisfies BookNotes),
  ],
  [
    "POST",
    /^\/annotations$/,
    async (_, body) => {
      const input = body as SaveNoteInput;
      const note = noteFrom(input, await getNote(input.id));
      await putNote(note);
      return saved(note);
    },
  ],
  [
    "PATCH",
    /^\/annotations\/([^/]+)$/,
    async ([id], body) => {
      const note = await getNote(id);
      if (!note) return missing();
      const { body: text, color } = body as { body?: string | null; color?: string };
      const next = {
        ...note,
        ...(text !== undefined ? { body: text } : {}),
        ...(color !== undefined ? { color } : {}),
        updatedAt: Date.now(),
      };
      await putNote(next);
      return saved(next);
    },
  ],
  [
    "DELETE",
    /^\/annotations\/([^/]+)$/,
    async ([id]) => {
      await deleteNote(id);
      return answer({});
    },
  ],
  [
    "PUT",
    /^\/books\/([^/]+)\/progress$/,
    async ([bookId], body) => {
      const { locator, progressPct } = body as { locator: Locator; progressPct: number };
      const book = await updateBook(bookId, { locator, progressPct, openedAt: Date.now() });
      return book ? answer({ progressPct, chapters: [] }) : missing();
    },
  ],
  [
    // Stretches of reading: taken, so the view stops holding them.
    "POST",
    /^\/sync$/,
    async (_, body) =>
      answer({ results: (body as { ops: { id: string }[] }).ops.map(({ id }) => ({ id })) }),
  ],
];

/** `fetch` for an API client whose book is on this computer. */
export const localFetch: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href);
  const path = url.pathname.replace(/^\/api\/v1/, "");
  const method = init?.method ?? "GET";
  if (method === "GET" && path.startsWith("/dictionary/"))
    return fetch(`${FOXING}${url.pathname}${url.search}`, { signal: init?.signal });
  for (const [verb, pattern, run] of routes) {
    const match = verb === method ? pattern.exec(path) : null;
    if (match)
      return run(
        match.slice(1).map(decodeURIComponent),
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      );
  }
  return answer({ status: 404, code: "not_found", detail: "Not available for this book." }, 404);
};
