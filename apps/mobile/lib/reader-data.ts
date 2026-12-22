import { keys, useBookNotes, useMyAnnotations } from "@foxing/client";
import type * as W from "@foxing/types";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { encodeLocator } from "@/components/reader/readium-helpers";
import { queueWrite } from "./api";
import { clientId } from "./sync-queue";

export type NewMine = Pick<
  W.SaveNoteInput,
  "quote" | "body" | "color" | "visibility" | "readId"
> & {
  type: "highlight" | "note" | "bookmark" | "commonplace";
  locator: W.Locator | null;
};

/** The notes people in the read can talk about at a passage: the leaders', the group's and the reader's own shared with this read (their notes for the book come from every read). A bare shared highlight has nothing to answer. */
export function passageNotes(layers: W.BookNotes | undefined, readId: string | null): W.ReadNote[] {
  if (!layers || !readId) return [];
  const shared = [
    ...layers.leader,
    ...layers.group,
    ...layers.mine.filter((m) => m.readId === readId),
  ];
  const byId = new Map(
    shared.filter((n) => !n.parentId && n.locator && n.body).map((n) => [n.id, n]),
  );
  return [...byId.values()];
}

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
        void queueWrite({ id, resource: "annotation", verb: "create", payload: note });
        return id;
      },
      removeAnnotation(id: string) {
        patchMine((mine) => mine.filter((m) => m.id !== id));
        void queueWrite({ id, resource: "annotation", verb: "delete" });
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
      saveWord(w: {
        word: string;
        definition: string;
        contextSentence?: string | null;
        aiContext?: string | null;
      }) {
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
  cfi: string;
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
        .map((m) => ({ id: m.id, cfi: encodeLocator(m.locator as W.Locator), name: m.body })),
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
