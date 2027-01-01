// Writes carry a client-made id, so a new highlight is on the page before the server answers and a failure takes it back off.
import type * as W from "@foxing/types";
import { type InfiniteData, useQuery } from "@tanstack/react-query";
import { path, qs } from "./http";
import { keys } from "./keys";
import { patchShelf } from "./library";
import { useApi } from "./provider";
import { patch, patchAll, useSeededQuery } from "capsomer/react/data";
import { sendReaction, useWrite } from "./query";

/** A book's notes for one viewer; with a read, the leaders' and the group's as the gate allows. */
const notesPath = (bookId: string, readId?: string | null, cursor?: string | null) =>
  path`/books/${bookId}/notes` + qs({ read: readId, cursor });

/** The reader draws every note it may show at once, so further pages (250 notes each) are joined on here, up to this many. */
const NOTE_PAGES = 4;

/** The reader's layers: the viewer's own notes, their read's, and on a classic the passages many readers marked. */
export function useBookNotes<S extends W.BookNotes | undefined = undefined>(
  bookId: string,
  readId: string | null,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      enabled: !!bookId,
      // One answer per read: the book page asks with no read and the reader with one, and they are not the same notes.
      queryKey: [...keys.annotations(bookId), readId ?? ""],
      queryFn: async () => {
        const all = await api.get<W.BookNotes>(notesPath(bookId, readId));
        for (let page = 1; all.nextCursor && page < NOTE_PAGES; page++) {
          const next = await api.get<W.BookNotes>(notesPath(bookId, readId, all.nextCursor));
          all.leader.push(...next.leader);
          all.group.push(...next.group);
          all.nextCursor = next.nextCursor;
        }
        return all;
      },
    },
    seed,
  );
}

/** Read once per opening: page turns save the position without reloading this. */
export function useReaderPage(idOrSlug: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.readerPage(idOrSlug),
    queryFn: () => api.get<W.ReaderPage>(path`/books/${idOrSlug}/reader`),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

function patchLayers(bookId: string, update: (l: W.BookNotes) => W.BookNotes) {
  // Every read's answer for this book holds the reader's own notes, so a write patches them all.
  return patchAll<W.BookNotes>(keys.annotations(bookId), update);
}

/** The reader's own lists (Highlights, Saved passages), page by page: a change or a delete shows there before the refetch. */
function patchMyLists(update: (notes: W.MyNotesPage["notes"]) => W.MyNotesPage["notes"]) {
  return patchAll<InfiniteData<W.MyNotesPage>>(keys.allMyAnnotations, (lists) => ({
    ...lists,
    pages: lists.pages.map((page) => ({ ...page, notes: update(page.notes) })),
  }));
}

const noteKeys = ({ bookId }: { bookId: string | null }) => [
  ...(bookId ? [keys.annotations(bookId)] : []),
  keys.allMyAnnotations,
  keys.readChapters,
  keys.meetings,
];

/** How a note looks until the server's copy arrives. `you` is its writer, shown on a reply. */
function draftNote(a: W.SaveNoteInput, you: W.ProfileSummary | null): W.ReadNote {
  return {
    id: a.id,
    type: a.type,
    bookId: a.bookId,
    readId: a.readId ?? null,
    chapterId: a.chapterId ?? null,
    locator: a.locator ?? null,
    quote: a.quote ?? null,
    body: a.body ?? null,
    color: a.color ?? null,
    visibility: a.visibility ?? "private",
    parentId: a.parentId ?? null,
    isPinned: false,
    containsSpoilers: !!a.containsSpoilers,
    author: you,
    likeCount: 0,
    likedByMe: false,
    replyCount: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/** Saves a note or a reply to one. The id is made here, so a repeated send is the same note. */
export function useSaveNote() {
  const api = useApi();
  return useWrite<W.SaveNoteInput & { you?: W.ProfileSummary }, W.SaveNoteResult>({
    write: async ({ you: _you, ...input }) => {
      const saved = await api.post<W.SaveNoteResult>("/annotations", input);
      // Sent again after an answer that got lost, the server answers with the note as first saved: what changed since goes on.
      const body = input.body ?? null;
      const color = input.color ?? saved.note.color;
      if (saved.note.body === body && saved.note.color === color) return saved;
      return api.patch<W.SaveNoteResult>(path`/annotations/${input.id}`, {
        body,
        ...(color ? { color } : {}),
      });
    },
    optimistic: ({ you, ...a }) =>
      a.bookId
        ? [
            patchLayers(a.bookId, (l) => ({
              ...l,
              mine: [...l.mine.filter((m) => m.id !== a.id), draftNote(a, you ?? null)],
              leader: l.leader.map(countReply(a.parentId, 1)),
              group: l.group.map(countReply(a.parentId, 1)),
            })),
          ]
        : [],
    invalidates: (a) => [...noteKeys(a), keys.streak],
  });
}

const countReply = (parentId: string | undefined, by: number) => (n: W.ReadNote) =>
  n.id === parentId ? { ...n, replyCount: n.replyCount + by } : n;

export function useUpdateAnnotation() {
  const api = useApi();
  return useWrite<{ bookId: string | null; id: string } & W.UpdateNoteInput, W.SaveNoteResult>({
    write: ({ id, bookId: _bookId, ...fields }) => api.patch(path`/annotations/${id}`, fields),
    optimistic: ({ bookId, id, readId: _readId, ...fields }) => {
      const changed = <N extends W.ReadNote>(m: N): N => (m.id === id ? { ...m, ...fields } : m);
      return [
        patchMyLists((notes) => notes.map(changed)),
        ...(bookId ? [patchLayers(bookId, (l) => ({ ...l, mine: l.mine.map(changed) }))] : []),
      ];
    },
    invalidates: noteKeys,
  });
}

/** The writer deletes their own note; a leader takes down a shared one, and may say why. */
export function useDeleteAnnotation() {
  const api = useApi();
  const without = (id: string) => (list: W.ReadNote[]) => list.filter((n) => n.id !== id);
  return useWrite<{ bookId: string | null; id: string; reason?: string }>({
    write: ({ id, reason }) =>
      api.delete(path`/annotations/${id}`, reason ? { reason } : undefined),
    optimistic: ({ bookId, id }) => [
      patchMyLists((notes) => notes.filter((n) => n.id !== id)),
      ...(bookId
        ? [
            patchLayers(bookId, (l) => ({
              ...l,
              mine: without(id)(l.mine),
              leader: without(id)(l.leader),
              group: without(id)(l.group),
            })),
          ]
        : []),
    ],
    invalidates: noteKeys,
  });
}

export function usePinNote() {
  const api = useApi();
  return useWrite<{ bookId: string | null; id: string; on: boolean }>({
    write: ({ id, on }) => api.put(path`/annotations/${id}/pin`, { on }),
    invalidates: noteKeys,
  });
}

export function useLikeAnnotation() {
  const api = useApi();
  return useWrite<{ bookId: string; id: string; on: boolean }>({
    write: ({ id, on }) => sendReaction(api, on, { targetType: "annotation", targetId: id }),
    optimistic: ({ bookId, id, on }) => {
      const like = (n: W.ReadNote) =>
        n.id === id && n.likedByMe !== on
          ? { ...n, likedByMe: on, likeCount: Math.max(0, n.likeCount + (on ? 1 : -1)) }
          : n;
      return [
        patchLayers(bookId, (l) => ({
          ...l,
          leader: l.leader.map(like),
          group: l.group.map(like),
        })),
      ];
    },
    invalidates: ({ bookId }) => [keys.annotations(bookId), keys.readChapters, keys.meetings],
  });
}

/** A stretch of reading. The id is made where it was read, so one sent twice is one session. */
export type ReadingSession = {
  id: string;
  bookId: string;
  startedAt: number;
  endedAt: number;
  pagesRead: number;
  avgWpm: number | null;
  lastWpm: number | null;
};

/** Sends stretches of reading as the phone's queue does, and answers with the ids the server is done with: any other is sent again. */
export function useLogSessions() {
  const api = useApi();
  return useWrite<ReadingSession[], string[]>({
    write: async (sessions) => {
      const { results } = await api.post<{ results: { id: string; retry?: boolean }[] }>("/sync", {
        ops: sessions.map(({ id, ...payload }) => ({
          id,
          resource: "session",
          verb: "create",
          payload,
          clientTs: payload.endedAt,
        })),
      });
      return results.filter((r) => !r.retry).map((r) => r.id);
    },
    invalidates: () => [keys.today, keys.stats, keys.streak, keys.goals],
  });
}

/**
 * Called on every settled page turn, so it patches the cached progress instead of refetching. `talk` is the read's chapters already
 * open to the reader: finishing another opens its notes, so the layers are read again.
 */
export function useSaveProgress(talk?: string[] | null) {
  const api = useApi();
  return useWrite<
    { bookId: string; locator: W.Locator; progressPct: number },
    W.SaveProgressResult
  >({
    write: ({ bookId, ...input }) => api.put(path`/books/${bookId}/progress`, input),
    optimistic: ({ bookId, locator, progressPct }) => [
      patch<W.MyBookState>(keys.myBook(bookId), (s) => ({
        ...s,
        status: s.status ?? "reading",
        progress: locator,
        progressPct,
      })),
      patchShelf("reading", (books) =>
        books.map((e) => (e.bookId === bookId ? { ...e, progressPct } : e)),
      ),
    ],
    invalidates: ({ bookId }, saved) =>
      talk && saved?.chapters.some((c) => c.finishedAt && !talk.includes(c.chapterId))
        ? [keys.annotations(bookId)]
        : [],
  });
}
