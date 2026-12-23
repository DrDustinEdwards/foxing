// The book's file on this phone. It comes from the API with the reader's sign-in and sits in that reader's own folder. A copy already
// here opens at once and is checked against the server meanwhile. What the check finds waits for the next open, since a book may be
// open: a changed book is swapped in then, and one no longer theirs is deleted.

import { onlineManager } from "@tanstack/react-query";
import * as FileSystem from "expo-file-system/legacy";

import { bookFilePath } from "@foxing/client";

import { sessionHeaders } from "@/lib/api";
import { webPage } from "./web-url";

// Among the caches, since every file here can be fetched again: the phone's backup leaves them out, a reader's own uploads included.
const ROOT = `${FileSystem.cacheDirectory}books/`;
// Where earlier builds kept them, inside the backup and out of sign-out's reach.
const OLD_ROOTS = ["books/", "epubs/"].map((name) => `${FileSystem.documentDirectory}${name}`);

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

// Downloads under way, by side file; and how many times the phone was cleared, so one that ends after a sign-out keeps nothing.
const running = new Set<string>();
let cleared = 0;

/** Deletes every book file on this phone, at sign-out. */
export async function clearBookFiles(): Promise<void> {
  cleared++;
  for (const root of [ROOT, ...OLD_ROOTS]) await remove(root);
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

async function fetchBookFile(key: string): Promise<string> {
  const file = bookFileOnPhone(key);
  const dir = file.slice(0, file.lastIndexOf("/") + 1);
  const next = `${file}.next`;
  for (const root of OLD_ROOTS) await remove(root);
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  // Side files an earlier run of the app left unfinished; one still being written is left alone.
  for (const name of await FileSystem.readDirectoryAsync(dir)) {
    const path = `${dir}${name}`;
    if (name.endsWith(".part") && path.startsWith(`${file}.`) && !running.has(path))
      await remove(path);
  }
  if ((await FileSystem.getInfoAsync(`${file}.gone`)).exists)
    for (const path of [file, `${file}.etag`, `${file}.gone`]) await remove(path);
  // What the last open's check brought.
  if ((await FileSystem.getInfoAsync(next)).exists)
    await install(
      next,
      file,
      await FileSystem.readAsStringAsync(`${next}.etag`).catch(() => undefined),
    );
  await remove(`${next}.etag`);

  if ((await FileSystem.getInfoAsync(file)).exists) {
    // A check that fails takes nothing away from a book already here.
    if (onlineManager.isOnline()) void download(key).catch(() => {});
    return file;
  }
  // A download can hang without failing (a body cut off on Android never settles), so the wait has an end.
  if ((await Promise.race([download(key), wait(120_000)])) === null)
    throw new Error("The book took too long to download.");
  return file;
}

/** Asks the server for the book, or whether our copy is still the book. A new copy waits beside one that is here, which may be open. */
async function download(key: string): Promise<void> {
  const file = bookFileOnPhone(key);
  const have = async () => (await FileSystem.getInfoAsync(file)).exists;
  const etag = (await have())
    ? await FileSystem.readAsStringAsync(`${file}.etag`).catch(() => null)
    : null;
  // Into a side file: a "not changed" answer has no body, and must not replace the copy.
  const part = `${file}.${Date.now()}.part`;
  const at = cleared;
  running.add(part);
  try {
    const result = await FileSystem.downloadAsync(
      webPage(`api/v1${bookFilePath(key.slice(key.indexOf("/") + 1))}`),
      part,
      { headers: { ...(await sessionHeaders()), ...(etag ? { "If-None-Match": etag } : {}) } },
    );
    if (at !== cleared) throw new Error("You signed out while the book was downloading.");
    // Header names arrive in whatever case the phone's network layer gives them.
    const header = (wanted: string) =>
      Object.entries(result.headers).find(([name]) => name.toLowerCase() === wanted)?.[1];
    // A hotel's sign-in page is answered with 200 too, and is no book.
    if (result.status === 200 && header("content-type")?.startsWith("application/epub+zip"))
      return await install(part, (await have()) ? `${file}.next` : file, header("etag"));
    if (result.status === 304) return;
    // The server says this reader may not open it any more.
    if (result.status === 403 || result.status === 404) {
      if (await have()) await FileSystem.writeAsStringAsync(`${file}.gone`, "");
      throw new Error("This book is not on your shelf any more.");
    }
    throw new Error("The book could not be downloaded. Try again in a moment.");
  } finally {
    running.delete(part);
    await remove(part);
  }
}
