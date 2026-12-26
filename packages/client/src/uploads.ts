// A reader's own book file: what may be sent, the words around it, and the sending, for the web and the phone. Foxing never opens a file
// with DRM; the server refuses one when it unpacks it, and says so on the book. Its own entry, outside the barrel.
import {
  type LibraryEntry,
  UPLOAD_MAX_BYTES,
  UPLOAD_TOO_BIG,
  type UploadItem,
} from "@foxing/types";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { type ApiClient, ApiError, path, writeErrorMessage } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

export const UPLOAD_FORMATS = [".epub", ".mobi", ".azw3", ".azw"];
export const UPLOAD_LABEL = "Add your own book";
export const UPLOAD_HINT = `A DRM-free EPUB or Kindle file (MOBI or AZW3), up to ${UPLOAD_MAX_BYTES / 1024 / 1024} MB. It stays private to you.`;
export const UPLOAD_REMOVE = {
  label: "Remove upload",
  title: (book: string) => `Remove ${book}?`,
  body: "The file you uploaded is deleted, with your notes and your place in it. This cannot be undone.",
};

/** Why a picked file cannot be sent, or null when it can. What is inside it is the server's to check. */
export function uploadProblem(file: { name: string; size: number }): string | null {
  const name = file.name.toLowerCase();
  if (!UPLOAD_FORMATS.some((end) => name.endsWith(end)))
    return "Choose an EPUB or Kindle file (MOBI or AZW3).";
  if (file.size === 0) return "That file is empty.";
  return file.size > UPLOAD_MAX_BYTES ? UPLOAD_TOO_BIG : null;
}

/** An upload still being unpacked, or one that could not be: there is nothing to open. */
export const uploadWaiting = (book: Partial<Pick<LibraryEntry, "fileStatus">>) =>
  !!book.fileStatus && book.fileStatus !== "ready";

/** What stands where the author does until the book is ready. */
export const uploadWords = (book: Partial<Pick<LibraryEntry, "fileProblem">>) =>
  book.fileProblem ?? "Adding...";

/** Long enough for the largest file at about 0.6 megabits a second. */
export const UPLOAD_WAIT_MS = 10 * 60_000;

/**
 * Sends the file raw. A phone's transfer can hang without failing, even when told to stop, so the phone gives the wait an end; a
 * browser's ends by itself.
 */
export async function sendUpload(api: ApiClient, file: Blob, waitMs?: number): Promise<UploadItem> {
  if (waitMs === undefined) return api.post<UploadItem>("/uploads", file);
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new ApiError(0, "timeout", "The upload took too long."));
      stop.abort();
    }, waitMs);
  });
  try {
    return await Promise.race([api.post<UploadItem>("/uploads", file, stop.signal), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The reader's own DRM-free EPUB or Kindle file, sent raw: it becomes a private book in the library, ready once unpacked. */
export function useUploadBook(waitMs?: number) {
  const api = useApi();
  return useWrite<Blob, UploadItem>({
    write: (file) => sendUpload(api, file, waitMs),
    invalidates: () => [keys.library],
  });
}

/** A classic from Project Gutenberg, by its number there: the server fetches the file and it lands as the reader's own upload. */
export function useAddClassic(onAdded: () => void) {
  const api = useApi();
  return useWrite<{ id: number }, UploadItem>({
    write: ({ id }) => api.post<UploadItem>(path`/uploads/classic/${id}`),
    invalidates: () => [keys.library],
    onSuccess: onAdded,
  });
}

type NamedFile = Blob & { name: string };

/**
 * Sends several files one after another, so a slow line carries one at a time. Answers with what was wrong with each that did not
 * go, named when there was more than one.
 */
export async function sendUploads(
  api: ApiClient,
  files: NamedFile[],
  next: (left: number) => void,
): Promise<string[]> {
  const problems: string[] = [];
  for (const [i, file] of files.entries()) {
    next(files.length - i);
    const problem =
      uploadProblem(file) ??
      (await sendUpload(api, file).then(
        () => null,
        (err: unknown) => writeErrorMessage(err),
      ));
    if (problem) problems.push(files.length > 1 ? `${file.name}: ${problem}` : problem);
  }
  return problems;
}

/** The browser's way in: any number of files at once, each a private book as it lands. `left` counts the ones still to go. */
export function useUploadBooks() {
  const api = useApi();
  const qc = useQueryClient();
  const [left, setLeft] = useState(0);
  const [problems, setProblems] = useState<string[]>([]);
  const shown = () => void qc.invalidateQueries({ queryKey: keys.library });
  const fire = async (files: NamedFile[]) => {
    setProblems([]);
    const said = await sendUploads(api, files, (n) => {
      setLeft(n);
      shown();
    });
    setProblems(said);
    setLeft(0);
    shown();
  };
  return { pending: left > 0, left, problems, fire };
}

export function useDeleteUpload() {
  const api = useApi();
  return useWrite<{ bookId: string }>({
    write: ({ bookId }) => api.delete(path`/uploads/${bookId}`),
    invalidates: () => [keys.library],
  });
}
