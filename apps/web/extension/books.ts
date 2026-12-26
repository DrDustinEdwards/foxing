// The reader's own books, kept on their computer: each book's files in the browser's private file store (the extension's origin),
// and the shelf, the notes and the place reached in IndexedDB. Nothing here leaves the computer.
import {
  BookFileError,
  type ExplodeResult,
  type PutFile,
  UNREADABLE,
  unpackBook,
} from "@foxing/core/book-open";
import type { ReadNote } from "@foxing/types";
import type { Locator } from "~/lib/reader/locator";

/** A book on the shelf. Its id is made here; `slug` is how the reader view names it (`u_`, an own copy). */
export interface LocalBook {
  id: string;
  title: string;
  author: string | null;
  /** The cover's path among the book's files, when it has one. */
  cover: string | null;
  fileName: string;
  addedAt: number;
  openedAt: number | null;
  locator: Locator | null;
  progressPct: number;
}

/** The file as the reader gave it, beside the files made from it. */
export const ORIGINAL = "original";

/** Tells every open page of the extension that the shelf changed, this one too: a place is saved after the reader is left. */
const SHELF_CHANGED = "foxing-shelf";
const tell = new BroadcastChannel(SHELF_CHANGED);

/** Calls `changed` whenever a book is added, removed or read further; answers how to stop. */
export function onShelfChange(changed: () => void): () => void {
  const hear = new BroadcastChannel(SHELF_CHANGED);
  hear.onmessage = changed;
  return () => hear.close();
}

const SHELF = "books";
const NOTES = "notes";

function request<T>(made: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    made.onsuccess = () => resolve(made.result);
    made.onerror = () => reject(made.error ?? new Error("the shelf could not be read"));
  });
}

let opened: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const open = indexedDB.open("foxing", 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(SHELF, { keyPath: "id" });
      open.result.createObjectStore(NOTES, { keyPath: "id" }).createIndex("book", "bookId");
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error("the shelf could not be opened"));
  });
  return opened;
}

async function store(name: string, mode: IDBTransactionMode = "readonly") {
  return (await database()).transaction(name, mode).objectStore(name);
}

/** A book's folder in the private file store. */
export async function bookFolder(id: string, create = false): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  const books = await root.getDirectoryHandle("books", { create: true });
  return books.getDirectoryHandle(id, { create });
}

/** One of a book's files by its path, or null when the book has no such file. */
export async function bookFile(id: string, path: string): Promise<File | null> {
  try {
    const parts = path.split("/");
    let folder = await bookFolder(id);
    for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part);
    return await (await folder.getFileHandle(parts.at(-1)!)).getFile();
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") return null;
    throw error;
  }
}

async function writeFile(
  root: FileSystemDirectoryHandle,
  path: string,
  chunks: AsyncIterable<BufferSource | Blob> | Iterable<BufferSource | Blob>,
) {
  const parts = path.split("/");
  let folder = root;
  for (const part of parts.slice(0, -1))
    folder = await folder.getDirectoryHandle(part, { create: true });
  const file = await (await folder.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
  try {
    for await (const chunk of chunks) await file.write(chunk);
    await file.close();
  } catch (error) {
    await file.abort();
    throw error;
  }
}

const json = (value: unknown) => [new Blob([JSON.stringify(value)])];

const coverOf = (manifest: ExplodeResult["manifest"]) =>
  manifest.resources.find((link) => link.rel?.includes("cover"))?.href ?? null;

/**
 * Opens an EPUB or Kindle file and puts it on the shelf. Throws a BookFileError, in words for the reader, for a file Foxing does not
 * open: one with copy protection, or one that is not a book.
 */
export async function addBook(file: File): Promise<LocalBook> {
  const id = crypto.randomUUID();
  const folder = await bookFolder(id, true);
  try {
    const put: PutFile = (path, _size, chunks) =>
      writeFile(folder, path, chunks as Iterable<BufferSource>);
    const { manifest, positionList } = await unpackBook(
      {
        size: file.size,
        read: async (offset, length) =>
          new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
      },
      put,
    );
    await writeFile(folder, "manifest.json", json(manifest));
    await writeFile(folder, "position-list.json", json(positionList));
    await writeFile(folder, ORIGINAL, [file]);
    const book: LocalBook = {
      id,
      title: manifest.metadata.title || file.name,
      author: manifest.metadata.author,
      cover: coverOf(manifest),
      fileName: file.name,
      addedAt: Date.now(),
      openedAt: null,
      locator: null,
      progressPct: 0,
    };
    await request((await store(SHELF, "readwrite")).put(book));
    tell.postMessage(null);
    return book;
  } catch (error) {
    await removeFiles(id);
    // Anything else a parser throws means the file is malformed.
    throw error instanceof BookFileError ? error : new BookFileError(UNREADABLE);
  }
}

async function removeFiles(id: string) {
  const root = await navigator.storage.getDirectory();
  const books = await root.getDirectoryHandle("books", { create: true });
  await books.removeEntry(id, { recursive: true }).catch(() => {});
}

/** The shelf, the book opened last first, then the newest. */
export async function listBooks(): Promise<LocalBook[]> {
  const books = await request<LocalBook[]>((await store(SHELF)).getAll());
  return books.sort((a, b) => (b.openedAt ?? b.addedAt) - (a.openedAt ?? a.addedAt));
}

export async function getBook(id: string): Promise<LocalBook | null> {
  return (await request<LocalBook | undefined>((await store(SHELF)).get(id))) ?? null;
}

/** Changes a book's row; answers null when the book is no longer on the shelf. */
export async function updateBook(
  id: string,
  change: Partial<Omit<LocalBook, "id">>,
): Promise<LocalBook | null> {
  const shelf = await store(SHELF, "readwrite");
  const book = await request<LocalBook | undefined>(shelf.get(id));
  if (!book) return null;
  const next = { ...book, ...change };
  await request(shelf.put(next));
  tell.postMessage(null);
  return next;
}

/** Takes a book off the shelf with its files and every note on it. */
export async function removeBook(id: string): Promise<void> {
  await request((await store(SHELF, "readwrite")).delete(id));
  const notes = await store(NOTES, "readwrite");
  for (const key of await request(notes.index("book").getAllKeys(id)))
    await request(notes.delete(key));
  await removeFiles(id);
  tell.postMessage(null);
}

export async function listNotes(bookId: string): Promise<ReadNote[]> {
  return request<ReadNote[]>((await store(NOTES)).index("book").getAll(bookId));
}

export async function getNote(id: string): Promise<ReadNote | null> {
  return (await request<ReadNote | undefined>((await store(NOTES)).get(id))) ?? null;
}

export async function putNote(note: ReadNote): Promise<void> {
  await request((await store(NOTES, "readwrite")).put(note));
}

export async function deleteNote(id: string): Promise<void> {
  await request((await store(NOTES, "readwrite")).delete(id));
}
