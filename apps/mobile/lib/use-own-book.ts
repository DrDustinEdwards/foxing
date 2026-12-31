import { OFFLINE_MESSAGE } from "@foxing/client";
import { uploadProblem, UPLOAD_WAIT_MS, useUploadBook } from "@foxing/client/uploads";
import { onlineManager } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { useRef, useState } from "react";
import { openedBook, setOpenedBook } from "@/lib/opened-book";

/** The reader's own DRM-free book, picked from the phone's files or handed over by another app, sent to become a private book in their library. */
export function useOwnBook() {
  const upload = useUploadBook(UPLOAD_WAIT_MS);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);

  /** Whether the picked book was sent; null when there was nothing to send. */
  async function send(
    take: () => Promise<{ name: string; copy: File } | null>,
  ): Promise<boolean | null> {
    if (busy.current) return null;
    busy.current = true;
    let copy: File | null = null;
    try {
      const taken = await take();
      if (!taken) return null;
      copy = taken.copy;
      // Said before a long upload is tried.
      const refused = onlineManager.isOnline()
        ? uploadProblem({ name: taken.name, size: copy.size })
        : OFFLINE_MESSAGE;
      setProblem(refused);
      return refused ? null : !!(await upload.run(copy));
    } catch {
      setProblem("That file could not be opened. Choose it again.");
      return null;
    } finally {
      busy.current = false;
      discard(copy);
    }
  }

  return {
    add: () => send(pick),
    addOpened: (address: string) => send(() => takeOpened(address)),
    pending: upload.pending,
    error: problem ?? upload.error,
  };
}

async function pick() {
  // Any file can be picked: phones disagree on what type an .azw3 is, and its name is checked before it is sent.
  const picked = (await DocumentPicker.getDocumentAsync()).assets?.[0];
  return picked ? { name: picked.name, copy: new File(picked.uri) } : null;
}

/** A copy under a name of ours: the other app's name for the file is not trusted, and the server reads what kind of book it is. */
async function takeOpened(address: string) {
  const copy = new File(Paths.cache, "opened.epub");
  await new File(address).copy(copy, { overwrite: true });
  return { name: copy.name, copy };
}

/** Forgets a book another app handed over, and the iPhone's copy of it in the app's inbox. One handed over since stays. */
export function forgetOpened(address: string): void {
  if (openedBook() === address) setOpenedBook(null);
  if (address.startsWith("file:")) discard(new File(address));
}

/** The book's copy among the caches, or in the inbox. */
function discard(copy: File | null): void {
  try {
    copy?.delete();
  } catch {
    // The phone empties its caches itself.
  }
}
