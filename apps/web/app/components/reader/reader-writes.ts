import {
  useBookNotes,
  useDeleteAnnotation,
  useLikeAnnotation,
  useSaveNote,
  useSaveProgress,
  useUpdateAnnotation,
} from "@foxing/client";
import { newId } from "capsomer/behavior/state-hooks";
import type { HighlightColor } from "@foxing/core";
import {
  useCallback,
  useEffect,
  useMemo,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import type { ReaderEngine } from "~/lib/reader/engine.client";
import type { Locator } from "~/lib/reader/locator";
import type { BookNotes } from "@foxing/types";
import { pageKeyAction, type ReaderNote, splitLayers } from "./reader-types";

/** The notes drawn over the book. They live in the shared cache: every write patches it first and rolls back on failure. */
export function useReaderLayers(bookId: string, readId: string | null, seed: BookNotes) {
  const layers = useBookNotes(bookId, readId, seed).data;
  return useMemo(() => splitLayers(layers), [layers]);
}

export function useReaderWrites({
  bookId,
  readId,
  talk,
  requireSignIn,
  setAttribution,
}: {
  bookId: string;
  /** The read whose seat the reader holds for this book, to share a note with; null when there is none. */
  readId: string | null;
  /** That read's chapters whose talk is open to the reader. */
  talk: string[] | null;
  requireSignIn: () => boolean;
  setAttribution: Dispatch<SetStateAction<ReaderNote | null>>;
}) {
  // Writes never swallow a failure: saving drives a role="status" indicator, writeError a role="alert" banner.
  const writes = [
    useSaveNote(),
    useUpdateAnnotation(),
    useDeleteAnnotation(),
    useLikeAnnotation(),
    useSaveProgress(talk),
  ] as const;
  const [saveNote, updateAnn, deleteAnn, likeAnn, saveProgress] = writes;
  const saveRun = saveNote.run;
  const updateFire = updateAnn.fire;
  const deleteFire = deleteAnn.fire;
  const likeFire = likeAnn.fire;
  const saving = writes.some((w) => w.pending);
  const writeError = writes.find((w) => w.error)?.error ?? null;
  const dismissWriteError = () => {
    for (const w of writes) w.reset();
  };

  const persistAnnotation = useCallback(
    async (payload: {
      type: "highlight" | "note" | "bookmark";
      locator: Locator;
      color?: HighlightColor;
      body?: string;
      quote?: string;
      /** Share it with the read; left out, the note takes the reader's usual audience. */
      share?: boolean;
    }) => {
      const { share, ...note } = payload;
      // False when the save failed (the error shows in the banner), so the caller keeps what the reader typed.
      const saved = await saveRun({
        ...note,
        id: newId(),
        bookId,
        ...(share && readId ? { visibility: "read" as const, readId } : {}),
      });
      return !!saved;
    },
    [bookId, readId, saveRun],
  );

  const patchAnnotation = useCallback(
    (id: string, patch: { color?: HighlightColor; body?: string | null }) => {
      updateFire({ bookId, id, ...patch });
    },
    [bookId, updateFire],
  );

  const removeAnnotation = useCallback(
    (id: string) => deleteFire({ bookId, id }),
    [bookId, deleteFire],
  );

  const toggleLike = useCallback(
    (other: ReaderNote) => {
      if (!requireSignIn()) return;
      const on = !other.likedByMe;
      setAttribution((cur) =>
        cur && cur.id === other.id
          ? { ...cur, likedByMe: on, likeCount: Math.max(0, cur.likeCount + (on ? 1 : -1)) }
          : cur,
      );
      likeFire({ bookId, id: other.id, on });
    },
    [requireSignIn, likeFire, bookId, setAttribution],
  );

  // A reply goes to the read the note was shared with; the server takes the read and chapter from that note.
  const postReply = useCallback(
    async (other: ReaderNote, body: string) => {
      if (!requireSignIn()) return false;
      const ok = await saveRun({ id: newId(), type: "comment", bookId, body, parentId: other.id });
      return !!ok;
    },
    [requireSignIn, saveRun, bookId],
  );

  return {
    saving,
    writeError,
    dismissWriteError,
    saveFire: saveProgress.fire,
    persistAnnotation,
    patchAnnotation,
    removeAnnotation,
    toggleLike,
    postReply,
  };
}

export function usePageKeys(engineRef: RefObject<ReaderEngine | null>, blocked: boolean) {
  useEffect(() => {
    if (blocked) return;
    const onKey = (e: KeyboardEvent) => {
      const action = pageKeyAction(e, document.activeElement);
      if (!action) return;
      e.preventDefault();
      if (action === "next") engineRef.current?.next();
      else engineRef.current?.prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [blocked, engineRef]);
}

/** Closing the tab or switching away unmounts nothing, so the position waiting out the save debounce is saved on hide. */
export function useFlushOnHide(flush: RefObject<() => void>) {
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flush.current();
    };
    const onPageHide = () => flush.current();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [flush]);
}
