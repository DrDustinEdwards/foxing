// The book's file on this phone. It comes from the API with the reader's sign-in and sits in that reader's own folder. A copy already
// here opens at once and is checked against the server meanwhile. What the check finds waits for the next open, since a book may be
// open: a changed book is swapped in then, and one no longer theirs is deleted.

import * as Sentry from "@sentry/react-native";
import { onlineManager } from "@tanstack/react-query";
import { requireNativeModule } from "expo";
import * as FileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";

import { bookFilePath } from "@foxing/client";

import { sessionHeaders } from "@/lib/api";
import { webPage } from "./web-url";

// Not among the caches: a phone low on space empties those, and a downloaded book must open with no connection. Every file here can be
// fetched again, so the phone's backup leaves the folder out: on Android plugins/with-backup-rules.js, on an iPhone `makeReaderFolder`.
const ROOT = `${FileSystem.documentDirectory}offline/`;
// Where the build before kept the same files, under the same names.
const LAST_ROOT = `${FileSystem.cacheDirectory}books/`;
// Where still earlier builds kept them.
const OLD_ROOTS = [
  `${FileSystem.documentDirectory}books/`,
  `${FileSystem.documentDirectory}epubs/`,
];

// modules/backup-exclude, which only an iPhone has.
const backup =
  Platform.OS === "ios"
    ? requireNativeModule<{ exclude(folder: string): Promise<void> }>("BackupExclude")
    : null;

/** The folder that holds everything this phone keeps for one reader. */
export function readerFolder(userId: string): string {
  return `${ROOT}${userId}/`;
}

let moving: Promise<void> | null = null;
/** Moves what the build before downloaded into its place here. Run before anything looks for a file, and never fails. */
export function moveLastFiles(): Promise<void> {
  moving ??= moveAll()
    .catch((error: unknown) => void Sentry.captureException(error))
    .finally(() => (moving = null));
  return moving;
}

async function moveAll(): Promise<void> {
  if (!(await FileSystem.getInfoAsync(LAST_ROOT)).exists) return;
  for (const reader of await FileSystem.readDirectoryAsync(LAST_ROOT)) {
    const [from, to] = [`${LAST_ROOT}${reader}/`, `${ROOT}${reader}/`];
    await makeFolder(to);
    const here = await FileSystem.readDirectoryAsync(to);
    for (const name of await FileSystem.readDirectoryAsync(from)) {
      // A book already here keeps its own version file; an unfinished download is of no use.
      const whole = name.replace(/\.epub\..*$/, ".epub");
      if (!here.includes(whole) && !name.endsWith(".part"))
        await FileSystem.moveAsync({ from: `${from}${name}`, to: `${to}${name}` });
    }
  }
  await remove(LAST_ROOT);
}

/** Makes that folder. The mark that keeps it out of an iPhone's backup is set each time, since sign-out deletes the folder with its mark. */
export async function makeReaderFolder(userId: string): Promise<void> {
  await moveLastFiles();
  await makeFolder(readerFolder(userId));
}

async function makeFolder(folder: string): Promise<void> {
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  // A book still opens when the mark could not be set.
  await backup?.exclude(ROOT).catch((error: unknown) => void Sentry.captureException(error));
}

/** Why a book could not be had, in words written for the reader. */
export class BookFileProblem extends Error {}

/** Where that copy sits once `ensureBookFile` has answered. */
export function bookFileOnPhone(key: string): string {
  return `${ROOT}${key}.epub`;
}

/** Names one reader's copy of one book. */
export function bookFileKey(userId: string, bookId: string): string {
  return `${userId}/${bookId}`;
}

// Downloads under way, by side file. One taken out before it ends keeps nothing.
const running = new Set<string>();

/** Deletes every book file on this phone, at sign-out. */
export async function clearBookFiles(): Promise<void> {
  running.clear();
  await moving;
  for (const root of [ROOT, LAST_ROOT, ...OLD_ROOTS]) await remove(root);
}

/** The ids of the books this phone holds for a reader. */
export async function downloadedBooks(userId: string): Promise<string[]> {
  await moveLastFiles();
  const dir = readerFolder(userId);
  if (!(await FileSystem.getInfoAsync(dir)).exists) return [];
  return (await FileSystem.readDirectoryAsync(dir))
    .filter((name) => name.endsWith(".epub"))
    .map((name) => name.slice(0, -".epub".length));
}

/** Takes one book off this phone; the next open downloads it again. */
export async function removeBookFile(key: string): Promise<void> {
  const file = bookFileOnPhone(key);
  // A check of this book still under way would put it back.
  for (const part of running) if (part.startsWith(`${file}.`)) running.delete(part);
  for (const end of ["", ".etag", ".next", ".next.etag", ".gone"]) await remove(`${file}${end}`);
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
  await makeReaderFolder(key.slice(0, key.indexOf("/")));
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
    throw new BookFileProblem("The book took too long to download.");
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
  running.add(part);
  try {
    const result = await FileSystem.downloadAsync(
      webPage(`api/v1${bookFilePath(key.slice(key.indexOf("/") + 1))}`),
      part,
      { headers: { ...(await sessionHeaders()), ...(etag ? { "If-None-Match": etag } : {}) } },
    );
    if (!running.has(part)) throw new BookFileProblem("The download was stopped.");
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
      throw new BookFileProblem("This book is not on your shelf any more.");
    }
    throw new BookFileProblem("The book could not be downloaded. Try again in a moment.");
  } finally {
    running.delete(part);
    await remove(part);
  }
}
