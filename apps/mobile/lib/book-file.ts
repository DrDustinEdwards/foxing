// The book's file on this phone. It comes from the API with the reader's sign-in, sits in that reader's own folder,
// and is checked against the server at each open: a changed book is fetched again, one no longer theirs is deleted.

import { onlineManager } from "@tanstack/react-query";
import * as FileSystem from "expo-file-system/legacy";

import { bookFilePath } from "@foxing/client";

import { API_URL, sessionHeaders } from "@/lib/api";

const ROOT = `${FileSystem.documentDirectory}books/`;
// Where files sat before they were kept per reader.
const OLD_ROOT = `${FileSystem.documentDirectory}epubs/`;

/** Names one reader's copy of one book. */
export function bookFileKey(userId: string, bookId: string): string {
  return `${userId}/${bookId}`;
}

/** Deletes every book file on this phone, at sign-out. */
export async function clearBookFiles(): Promise<void> {
  await FileSystem.deleteAsync(ROOT, { idempotent: true });
  await FileSystem.deleteAsync(OLD_ROOT, { idempotent: true });
}

// Returns the file:// URI of the book, since ReadiumView only accepts local paths. Callers opening the same book share one fetch.
const inFlight = new Map<string, Promise<string>>();
export function ensureBookFile(key: string): Promise<string> {
  let pending = inFlight.get(key);
  if (!pending) {
    pending = fetchBookFile(key).finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  return pending;
}

async function fetchBookFile(key: string): Promise<string> {
  const file = `${ROOT}${key}.epub`;
  const tagFile = `${file}.etag`;
  const part = `${file}.part`;
  const have = (await FileSystem.getInfoAsync(file)).exists;
  // Offline, the copy already here opens as it is.
  if (have && !onlineManager.isOnline()) return file;

  await FileSystem.makeDirectoryAsync(file.slice(0, file.lastIndexOf("/")), {
    intermediates: true,
  });
  const etag = have ? await FileSystem.readAsStringAsync(tagFile).catch(() => null) : null;
  let result: FileSystem.FileSystemDownloadResult;
  try {
    // Into a side file: a "not changed" answer has no body, and must not replace the copy.
    result = await FileSystem.downloadAsync(
      `${API_URL}/api/v1${bookFilePath(key.slice(key.indexOf("/") + 1))}`,
      part,
      { headers: { ...(await sessionHeaders()), ...(etag ? { "If-None-Match": etag } : {}) } },
    );
  } catch (e) {
    if (have) return file;
    throw e;
  }
  if (result.status === 200) {
    await FileSystem.deleteAsync(file, { idempotent: true });
    await FileSystem.moveAsync({ from: part, to: file });
    // Header names arrive in whatever case the phone's network layer gives them; the server compares the strong form.
    const sent = Object.entries(result.headers).find(
      ([name]) => name.toLowerCase() === "etag",
    )?.[1];
    if (sent) await FileSystem.writeAsStringAsync(tagFile, sent.replace(/^W\//, ""));
    else await FileSystem.deleteAsync(tagFile, { idempotent: true });
    return file;
  }
  await FileSystem.deleteAsync(part, { idempotent: true });
  if (result.status === 304 && have) return file;
  // The server says this reader may not open it any more.
  if (result.status === 403 || result.status === 404) {
    await FileSystem.deleteAsync(file, { idempotent: true });
    await FileSystem.deleteAsync(tagFile, { idempotent: true });
  }
  throw new Error(`download failed: HTTP ${result.status}`);
}
