import { OFFLINE_MESSAGE } from "@foxing/client";
import { uploadProblem, UPLOAD_WAIT_MS, useUploadBook } from "@foxing/client/uploads";
import { onlineManager } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useRef, useState } from "react";

/** The reader's own DRM-free book, picked from the phone's files and sent to become a private book in their library. */
export function useOwnBook() {
  const upload = useUploadBook(UPLOAD_WAIT_MS);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);

  /** Whether the picked book was sent; null when there was nothing to send. */
  async function add(): Promise<boolean | null> {
    if (busy.current) return null;
    busy.current = true;
    let copy: File | null = null;
    try {
      // Any file can be picked: phones disagree on what type an .azw3 is, and its name is checked here.
      const picked = (await DocumentPicker.getDocumentAsync()).assets?.[0];
      if (!picked) return null;
      copy = new File(picked.uri);
      // A write made offline waits for a connection without saying so.
      const refused = onlineManager.isOnline()
        ? uploadProblem({ name: picked.name, size: copy.size })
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

  return { add, pending: upload.pending, error: problem ?? upload.error };
}

/** The picker's own copy of the book, among the caches. */
function discard(copy: File | null): void {
  try {
    copy?.delete();
  } catch {
    // The phone empties its caches itself.
  }
}
