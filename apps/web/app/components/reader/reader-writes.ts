import {
  useBookNotes,
  useDeleteAnnotation,
  useLikeAnnotation,
  useLogSessions,
  type ReadingSession,
  useSaveNote,
  useSaveProgress,
  useUpdateAnnotation,
} from "@foxing/client";
import { closeStretch, resume, startTally, turnPage } from "@foxing/client/reading-tally";
import { newId } from "capsomer/behavior/state-hooks";
import { annotationPct, type HighlightColor } from "@foxing/core";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { ReaderEngine } from "~/lib/reader/engine.client";
import { type Locator, samePosition } from "~/lib/reader/locator";
import { type ReaderNote, splitLayers } from "~/lib/reader/marks";
import type { BookNotes } from "@foxing/types";

const PROGRESS_DEBOUNCE = 1500;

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
}: {
  bookId: string;
  /** The read whose seat the reader holds for this book, to share a note with; null when there is none. */
  readId: string | null;
  /** That read's chapters whose talk is open to the reader. */
  talk: string[] | null;
  requireSignIn: () => boolean;
}) {
  // These writes never swallow a failure: saving drives a role="status" indicator, writeError a role="alert" banner.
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
      /** Made when the passage was picked, so a second press or a retry is the same note. */
      id: string;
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
      likeFire({ bookId, id: other.id, on: !other.likedByMe });
    },
    [requireSignIn, likeFire, bookId],
  );

  // A reply goes to the read the note was shared with; the server takes the read and chapter from that note.
  const postReply = useCallback(
    async (other: ReaderNote, id: string, body: string) => {
      if (!requireSignIn()) return false;
      const ok = await saveRun({ id, type: "comment", bookId, body, parentId: other.id });
      return !!ok;
    },
    [requireSignIn, saveRun, bookId],
  );

  return {
    saving,
    savingNote: saveNote.pending,
    writeError,
    dismissWriteError,
    saveProgress: saveProgress.run,
    persistAnnotation,
    patchAnnotation,
    removeAnnotation,
    toggleLike,
    postReply,
  };
}

type KeyLike = {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
};

/**
 * What a key press does to the page. Browser shortcuts (Alt or Cmd with an arrow is Back and Forward) are left
 * alone, and so are keys typed into a field, slider or select; Space is not taken from a focused button or link,
 * where it activates it.
 */
export function pageKeyAction(e: KeyLike, target: Element | null): "next" | "prev" | null {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  const el = target as HTMLElement | null;
  if (
    el?.isContentEditable ||
    el?.closest?.("input,textarea,select,[role=slider],[contenteditable=true]")
  ) {
    return null;
  }
  const activatable = !!el?.closest?.(
    "button,a[href],summary,[role=button],[role=tab],[role=menuitem]",
  );
  if (e.key === " ") return activatable ? null : "next";
  if (e.key === "ArrowRight" || e.key === "PageDown") return "next";
  if (e.key === "ArrowLeft" || e.key === "PageUp") return "prev";
  return null;
}

export function usePageKeys(engine: ReaderEngine | null, blocked: boolean) {
  useEffect(() => {
    if (blocked) return;
    const onKey = (e: KeyboardEvent) => {
      // A modal over the page (the finish screens) holds the keys.
      if (document.querySelector("dialog:modal")) return;
      const action = pageKeyAction(e, document.activeElement);
      if (!action) return;
      e.preventDefault();
      engine?.[action]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [blocked, engine]);
}

/**
 * Where the reader is, and how much they read. The place is saved once they rest on it; a stretch of reading every five minutes; both
 * at once when they leave, since closing the tab unmounts nothing. The log is sent quietly: what the server did not take goes again. The count is the phone's (reading-tally). `jump` is said before a
 * move that is no page turn: the page left was not read to its end.
 */
export function useReadingProgress(
  bookId: string,
  initial: Locator | null,
  save: ReturnType<typeof useReaderWrites>["saveProgress"],
) {
  const { run: log } = useLogSessions();
  const waiting = useRef<Locator | null>(null);
  const saved = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settled = useRef<Locator | null>(null);
  // The page the book opens at was not turned to.
  const jumped = useRef(true);
  const tally = useRef(startTally(0));
  const unsent = useRef<ReadingSession[]>([]);
  const sent = useRef(0);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const at = waiting.current;
    waiting.current = null;
    if (!at || samePosition(at, saved.current)) return;
    // Only a place the server took counts as saved. One it did not waits again, for the next page turn or the reader
    // leaving, unless a newer place is already waiting. An answer that comes after a later save was sent says nothing.
    const turn = ++sent.current;
    void save({ bookId, locator: at, progressPct: annotationPct(at) ?? 0 }).then((ok) => {
      if (turn !== sent.current) return;
      if (ok) saved.current = at;
      else waiting.current ??= at;
    });
  }, [bookId, save]);

  const closeTally = useCallback(() => {
    const { session, tally: next } = closeStretch(tally.current, Date.now());
    tally.current = next;
    if (session) unsent.current.push({ id: newId(), bookId, ...session });
    if (unsent.current.length === 0) return;
    // A request holds only so many, so a long backlog goes a part at a time.
    void log(unsent.current.slice(0, 100)).then((done) => {
      if (done) unsent.current = unsent.current.filter((s) => !done.includes(s.id));
    });
  }, [bookId, log]);

  useEffect(() => {
    tally.current = startTally(Date.now());
    const leave = () => {
      flush();
      closeTally();
    };
    const onShown = () => {
      if (document.visibilityState === "hidden") leave();
      else tally.current = resume(tally.current, Date.now());
    };
    const every = setInterval(closeTally, 5 * 60_000);
    document.addEventListener("visibilitychange", onShown);
    window.addEventListener("pagehide", leave);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", onShown);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [flush, closeTally]);

  const onPlace = useCallback(
    (at: Locator) => {
      waiting.current = at;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        // The words on a page are not known here, so no speed is worked out.
        if (!samePosition(at, settled.current))
          tally.current = turnPage(tally.current, Date.now(), 0, jumped.current);
        settled.current = at;
        jumped.current = false;
        flush();
      }, PROGRESS_DEBOUNCE);
    },
    [flush],
  );
  const jump = useCallback(() => {
    jumped.current = true;
  }, []);
  return { onPlace, jump };
}
