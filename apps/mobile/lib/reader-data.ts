import { keys, useBookNotes, useMyAnnotations } from "@foxing/client";
import type * as W from "@foxing/types";
import { type InfiniteData, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { encodeLocator } from "@/components/reader/readium-helpers";
import { queryClient, queueWrite } from "./api";
import { clientId } from "./sync-queue";

export type NewMine = Pick<
  W.SaveNoteInput,
  "quote" | "body" | "color" | "visibility" | "readId"
> & {
  type: "highlight" | "note" | "bookmark" | "commonplace";
  locator: W.Locator | null;
};

/** How a note written on this phone looks until the server's copy arrives. */
export function queuedNote(id: string, a: Omit<W.SaveNoteInput, "id">): W.ReadNote {
  const now = Date.now();
  return {
    id,
    type: a.type,
    bookId: a.bookId,
    readId: a.readId ?? null,
    chapterId: null,
    locator: a.locator ?? null,
    quote: a.quote ?? null,
    body: a.body ?? null,
    color: a.color ?? null,
    visibility: a.visibility ?? "private",
    parentId: null,
    isPinned: false,
    containsSpoilers: false,
    author: null,
    likeCount: 0,
    likedByMe: false,
    replyCount: 0,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Changes one of the reader's own notes, or with no fields deletes it. It goes through the queue, so it holds with no connection,
 * and shows at once in the lists under Me and in the book's margin. False, and the reader is told, when the phone could not keep it.
 */
export async function changeNote(
  { id, bookId }: { id: string; bookId: string | null },
  fields: W.UpdateNoteInput | null,
): Promise<boolean> {
  const kept = await queueWrite(
    fields
      ? { id, resource: "annotation", verb: "update", payload: fields }
      : { id, resource: "annotation", verb: "delete" },
  );
  if (!kept) return false;
  const apply = <N extends W.ReadNote>(notes: N[]): N[] =>
    fields
      ? notes.map((n) => (n.id === id ? { ...n, ...fields } : n))
      : notes.filter((n) => n.id !== id);
  queryClient.setQueriesData<InfiniteData<W.MyNotesPage>>(
    { queryKey: keys.allMyAnnotations },
    (all) => all && { ...all, pages: all.pages.map((p) => ({ ...p, notes: apply(p.notes) })) },
  );
  // Every read's answer for this book holds the reader's own notes.
  if (bookId)
    queryClient.setQueriesData<W.BookNotes>(
      { queryKey: keys.annotations(bookId) },
      (l) => l && { ...l, mine: apply(l.mine) },
    );
  return true;
}

/** Marks a saved word mastered or not, through the queue like the save that made it. The server reads a word's op whole. */
export async function setMastered(w: W.VocabularyWord, mastered: boolean): Promise<void> {
  const { id, word, definition } = w;
  const kept = await queueWrite({
    id,
    resource: "vocabulary",
    verb: "update",
    payload: { word, definition, mastered },
  });
  if (kept)
    queryClient.setQueryData<W.VocabularyWord[]>(keys.vocabulary, (words) =>
      words?.map((each) => (each.id === id ? { ...each, mastered } : each)),
    );
}

/** Removes a saved word through the queue, so it goes after any change still queued for it, which would make the word again. */
export async function removeWord(id: string): Promise<void> {
  if (await queueWrite({ id, resource: "vocabulary", verb: "delete" }))
    queryClient.setQueryData<W.VocabularyWord[]>(keys.vocabulary, (words) =>
      words?.filter((each) => each.id !== id),
    );
}

export function useReaderWrites(bookId: string | null) {
  const qc = useQueryClient();
  return useMemo(() => {
    const patchMine = (update: (mine: W.ReadNote[]) => W.ReadNote[]) => {
      if (!bookId) return;
      // Every read's answer for this book holds the reader's own notes.
      qc.setQueriesData<W.BookNotes>({ queryKey: keys.annotations(bookId) }, (l) =>
        l ? { ...l, mine: update(l.mine) } : l,
      );
    };
    return {
      addAnnotation(a: NewMine): string | null {
        if (!bookId) return null;
        const id = clientId();
        // The server refuses a highlight without a color.
        const note = { bookId, ...a, ...(a.type === "highlight" && { color: a.color ?? "amber" }) };
        patchMine((mine) => [...mine, queuedNote(id, note)]);
        void queueWrite({ id, resource: "annotation", verb: "create", payload: note }).then(
          // Not kept by the phone, so not shown as saved.
          (kept) => {
            if (!kept) patchMine((mine) => mine.filter((m) => m.id !== id));
          },
        );
        return id;
      },
      removeAnnotation(id: string) {
        void changeNote({ id, bookId }, null);
      },
      saveBook(fields: {
        status?: W.ShelfStatus;
        progress?: W.Locator | null;
        progressPct?: number;
        startedAt?: number | null;
        finishedAt?: number | null;
      }) {
        if (!bookId) return;
        // The loaded pages follow the save, so a reopen (or a relaunch with no connection) starts at this place, not the one first loaded.
        const { progress, progressPct, status } = fields;
        if (progress !== undefined)
          qc.setQueryData<W.ReaderPage>(keys.readerPage(bookId), (page) =>
            page ? { ...page, initialLocator: progress } : page,
          );
        qc.setQueryData<W.MyBookState>(keys.myBook(bookId), (mine) =>
          mine
            ? {
                ...mine,
                ...(progressPct === undefined ? {} : { progressPct }),
                ...(status === undefined ? {} : { status }),
              }
            : mine,
        );
        void queueWrite({ resource: "user_book", verb: "update", payload: { bookId, ...fields } });
      },
      logSession(s: {
        startedAt: number;
        endedAt: number;
        pagesRead: number;
        avgWpm?: number | null;
        lastWpm?: number | null;
      }) {
        if (!bookId) return;
        void queueWrite({ resource: "session", verb: "create", payload: { bookId, ...s } });
      },
      saveWord(w: { word: string; definition: string; contextSentence?: string | null }) {
        void queueWrite({
          resource: "vocabulary",
          verb: "create",
          payload: { bookId, lookedUpAt: Date.now(), ...w },
        });
      },
    };
  }, [qc, bookId]);
}

export interface BookmarkRow {
  id: string;
  spot: string;
  name: string | null;
}

export function useBookmarks(
  bookId: string | null,
  readId: string | null,
): {
  bookmarks: BookmarkRow[];
  loading: boolean;
} {
  const layers = useBookNotes(bookId ?? "", readId);
  const mine = layers.data?.mine;
  const bookmarks = useMemo(
    () =>
      (mine ?? [])
        .filter((m) => m.type === "bookmark" && m.locator)
        .map((m) => ({ id: m.id, spot: encodeLocator(m.locator as W.Locator), name: m.body })),
    [mine],
  );
  return { bookmarks, loading: layers.isPending };
}

/** Every one of the reader's own notes of these types: the lists under Me show all of them, so the later pages are fetched as soon as each arrives. */
export function useAllMyNotes(types: W.NoteType[]) {
  const query = useMyAnnotations(types);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  // A page that failed is not asked for again by itself: the screen's retry does that.
  const failed = query.isFetchNextPageError;
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !failed) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, failed, fetchNextPage]);
  const notes = useMemo(() => query.data?.pages.flatMap((p) => p.notes) ?? [], [query.data]);
  return { ...query, notes };
}
