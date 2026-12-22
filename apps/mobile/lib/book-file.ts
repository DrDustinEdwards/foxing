// The book's file on this phone. It comes from the API with the reader's sign-in, sits in that reader's own folder,
// and is checked against the server at each open: a changed book is fetched again, one no longer theirs is deleted.

import { onlineManager } from "@tanstack/react-query";
import * as FileSystem from "expo-file-system/legacy";

import { bookFilePath } from "@foxing/client";

import { API_URL, sessionHeaders } from "@/lib/api";

const ROOT = `${FileSystem.documentDirectory}books/`;
// Where files sat before they were kept per reader.
const OLD_ROOT = `${FileSystem.documentDirectory}epubs/`;

/** The folder that holds everything this phone keeps for one reader. */
export function readerFolder(userId: string): string {
  return `${ROOT}${userId}/`;
}

/** Where that copy sits once `ensureBookFile` has answered. */
export function bookFileOnPhone(key: string): string {
  return `${ROOT}${key}.epub`;
}

/** Names one reader's copy of one book. */
export function bookFileKey(userId: string, bookId: string): string {
  return `${userId}/${bookId}`;
}

// Downloads still running after their open stopped waiting, by side file; and how many times the phone was cleared,
// so one that ends after a sign-out keeps nothing.
const running = new Set<string>();
let cleared = 0;

/** Deletes every book file on this phone, at sign-out. */
export async function clearBookFiles(): Promise<void> {
  cleared++;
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

const wait = (ms: number) => new Promise<null>((done) => setTimeout(() => done(null), ms));

async function remove(path: string): Promise<void> {
  await FileSystem.deleteAsync(path, { idempotent: true });
}

/** Puts a finished download in place of the copy, with the version the server gave it. */
async function install(from: string, to: string, etag: string | undefined): Promise<void> {
  await remove(to);
  await FileSystem.moveAsync({ from, to });
  // The server compares the strong form.
  if (etag) await FileSystem.writeAsStringAsync(`${to}.etag`, etag.replace(/^W\//, ""));
  else await remove(`${to}.etag`);
}

let oldRootGone = false;

async function fetchBookFile(key: string): Promise<string> {
  const file = bookFileOnPhone(key);
  const dir = file.slice(0, file.lastIndexOf("/") + 1);
  const next = `${file}.next`;
  if (!oldRootGone) {
    oldRootGone = true;
    await remove(OLD_ROOT).catch(() => {});
  }
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  // Side files an earlier run of the app left unfinished; one still being written is left alone.
  for (const name of await FileSystem.readDirectoryAsync(dir)) {
    const path = `${dir}${name}`;
    if (name.endsWith(".part") && path.startsWith(`${file}.`) && !running.has(path))
      await remove(path);
  }
  // A download that finished after an earlier open stopped waiting for it. It was not swapped in then, under an open book.
  if ((await FileSystem.getInfoAsync(next)).exists)
    await install(
      next,
      file,
      await FileSystem.readAsStringAsync(`${next}.etag`).catch(() => undefined),
    );
  await remove(`${next}.etag`);

  const have = (await FileSystem.getInfoAsync(file)).exists;
  // Offline, the copy already here opens as it is.
  if (have && !onlineManager.isOnline()) return file;

  const etag = have ? await FileSystem.readAsStringAsync(`${file}.etag`).catch(() => null) : null;
  // Into a side file: a "not changed" answer has no body, and must not replace the copy.
  const part = `${file}.${Date.now()}.part`;
  const at = cleared;
  // The sign-in is read inside the download, so a failure there is handled like any failed download.
  const answer = sessionHeaders().then((signIn) =>
    FileSystem.downloadAsync(
      `${API_URL}/api/v1${bookFilePath(key.slice(key.indexOf("/") + 1))}`,
      part,
      {
        headers: { ...signIn, ...(etag ? { "If-None-Match": etag } : {}) },
      },
    ),
  );
  // Header names arrive in whatever case the phone's network layer gives them.
  const etagOf = (result: FileSystem.FileSystemDownloadResult) =>
    Object.entries(result.headers).find(([name]) => name.toLowerCase() === "etag")?.[1];
  let result: FileSystem.FileSystemDownloadResult | null;
  try {
    // A download can hang without failing (a body cut off on Android never settles), so the wait has an end:
    // short when a copy is here to open, long for a first download.
    result = await Promise.race([answer, wait(have ? 8000 : 120_000)]);
  } catch (e) {
    if (have) return file;
    throw e;
  }
  if (!result) {
    // Still running: if it ends well, keep it for the next open.
    running.add(part);
    void answer
      .then(async (late) => {
        if (late.status !== 200 || at !== cleared) return remove(part);
        await install(part, next, etagOf(late));
      })
      .catch(() => {})
      .finally(() => running.delete(part));
    if (have) return file;
    throw new Error("The book took too long to download.");
  }
  // The reader signed out while it downloaded: nothing is kept.
  if (at !== cleared) {
    await remove(part);
    throw new Error("Signed out.");
  }
  if (result.status === 200) {
    await install(part, file, etagOf(result));
    return file;
  }
  await remove(part);
  if (result.status === 304 && have) return file;
  // The server says this reader may not open it any more.
  if (result.status === 403 || result.status === 404) {
    await remove(file);
    await remove(`${file}.etag`);
    // A download of it still running must not bring it back at the next open.
    cleared++;
  }
  // A server having a bad moment does not take away a book already here.
  if (have && (result.status >= 500 || result.status === 429)) return file;
  throw new Error(`download failed: HTTP ${result.status}`);
}
