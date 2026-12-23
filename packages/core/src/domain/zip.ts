// Reads a ZIP from storage a window at a time and inflates one file at a time, so memory stays flat whatever the book's size.
// The limits are checked against the archive's directory first, then again while inflating: a crafted directory can lie.

/** What is wrong with a book's file, in words for the reader. */
export class BookFileError extends Error {}

export const UNREADABLE = "That file is not a readable EPUB.";
export const DRM = "This book has DRM. Foxing only opens DRM-free books.";
export const TOO_LARGE = "That book is too large once opened.";

export interface ZipSource {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

export interface ZipLimits {
  files: number;
  fileBytes: number;
  totalBytes: number;
}

interface ZipEntry {
  name: string;
  size: number;
  packed: number;
  method: number;
  offset: number;
}

export interface Zip {
  /** By name, in the order the archive stores them. */
  entries: Map<string, ZipEntry>;
  /** One file's bytes. Read one file at a time: they share the window. */
  read(entry: ZipEntry): AsyncGenerator<Uint8Array>;
}

const WINDOW_BYTES = 1024 * 1024;
const SLICE_BYTES = 64 * 1024;
const END_BYTES = 22;
const DIRECTORY_ENTRY_BYTES = 46;
const LOCAL_HEADER_BYTES = 30;
// A directory entry with the longest name anyone uses; the directory is held whole, so its size needs a limit too.
const DIRECTORY_BYTES_PER_FILE = 1024;

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** Any part of a stored file, read a window at a time. What it gives is good until the next call. */
export function windowed(source: ZipSource, unreadable: string) {
  let start = 0;
  let held: Uint8Array = new Uint8Array();
  return async (offset: number, length: number): Promise<Uint8Array> => {
    if (offset + length > source.size) throw new BookFileError(unreadable);
    if (offset < start || offset + length > start + held.length) {
      const want = Math.min(Math.max(length, WINDOW_BYTES), source.size - offset);
      held = await source.read(offset, want);
      start = offset;
    }
    return held.subarray(offset - start, offset - start + length);
  };
}

export async function openZip(source: ZipSource, limits?: ZipLimits): Promise<Zip> {
  const bytes = windowed(source, UNREADABLE);
  const entries = readDirectory(await directoryBytes(source.size, bytes, limits), limits);

  async function* packed(entry: ZipEntry) {
    const header = view(await bytes(entry.offset, LOCAL_HEADER_BYTES));
    if (header.getUint32(0, true) !== 0x04034b50) throw new BookFileError(UNREADABLE);
    let at =
      entry.offset + LOCAL_HEADER_BYTES + header.getUint16(26, true) + header.getUint16(28, true);
    for (const end = at + entry.packed; at < end;) {
      const length = Math.min(SLICE_BYTES, end - at);
      yield await bytes(at, length);
      at += length;
    }
  }

  async function* read(entry: ZipEntry) {
    let size = 0;
    for await (const chunk of entry.method === 0 ? packed(entry) : inflate(packed(entry))) {
      size += chunk.byteLength;
      if (size > entry.size) throw new BookFileError(TOO_LARGE);
      yield chunk;
    }
    if (size !== entry.size) throw new BookFileError(UNREADABLE);
  }

  return { entries, read };
}

/** A pulled stream: the packed bytes are read only as fast as the output is taken, so a bomb expands only as far as it is read. */
async function* inflate(packed: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  const chunks = packed[Symbol.asyncIterator]();
  const source = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    cancel: () => void chunks.return?.(),
  });
  const reader = source
    .pipeThrough(
      new DecompressionStream("deflate-raw") as ReadableWritablePair<Uint8Array, Uint8Array>,
    )
    .getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } catch (err) {
    if (err instanceof BookFileError) throw err;
    throw new BookFileError(UNREADABLE);
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** The name as a path inside the book's folder: "../" cannot climb out of it. */
function insideBook(name: string): string {
  const kept: string[] = [];
  for (const part of name.split("/")) {
    if (part === "..") kept.pop();
    else if (part && part !== ".") kept.push(part);
  }
  return kept.join("/");
}

async function directoryBytes(
  size: number,
  bytes: (offset: number, length: number) => Promise<Uint8Array>,
  limits?: ZipLimits,
): Promise<Uint8Array> {
  // The end record sits last, before a comment of at most 65,535 bytes.
  const tailLength = Math.min(size, END_BYTES + 0xffff);
  const tail = view(await bytes(size - tailLength, tailLength));
  let end = tailLength - END_BYTES;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new BookFileError(UNREADABLE);
  const length = tail.getUint32(end + 12, true);
  if (limits && length > limits.files * DIRECTORY_BYTES_PER_FILE)
    throw new BookFileError(TOO_LARGE);
  return bytes(tail.getUint32(end + 16, true), length);
}

/** One more file against the limits; the running total of their sizes comes back. */
function checkEntry(size: number, count: number, total: number, limits: ZipLimits): number {
  if (count > limits.files)
    throw new BookFileError(
      `That book has more than ${limits.files.toLocaleString("en-US")} files inside.`,
    );
  if (size > limits.fileBytes)
    throw new BookFileError(
      `That book has a file over ${limits.fileBytes / 1024 / 1024} MB inside.`,
    );
  if (total + size > limits.totalBytes) throw new BookFileError(TOO_LARGE);
  return total + size;
}

/** An archive made in memory held to the same limits as one read from its directory. */
export function checkLimits(entries: Iterable<{ size: number }>, limits?: ZipLimits) {
  if (!limits) return;
  let count = 0;
  let total = 0;
  for (const { size } of entries) total = checkEntry(size, ++count, total, limits);
}

function readDirectory(directory: Uint8Array, limits?: ZipLimits): Map<string, ZipEntry> {
  const found: ZipEntry[] = [];
  const data = view(directory);
  let total = 0;
  for (let at = 0; at + DIRECTORY_ENTRY_BYTES <= directory.length;) {
    if (data.getUint32(at, true) !== 0x02014b50) throw new BookFileError(UNREADABLE);
    const nameStart = at + DIRECTORY_ENTRY_BYTES;
    const nameEnd = nameStart + data.getUint16(at + 28, true);
    const rawName = new TextDecoder().decode(directory.subarray(nameStart, nameEnd));
    const entry = {
      name: insideBook(rawName),
      size: data.getUint32(at + 24, true),
      packed: data.getUint32(at + 20, true),
      method: data.getUint16(at + 10, true),
      offset: data.getUint32(at + 42, true),
    };
    const encrypted = data.getUint16(at + 8, true) & 1;
    at = nameEnd + data.getUint16(at + 30, true) + data.getUint16(at + 32, true);
    if (!entry.name || rawName.endsWith("/")) continue;
    if (encrypted || (entry.method !== 0 && entry.method !== 8))
      throw new BookFileError(UNREADABLE);
    found.push(entry);
    if (limits) total = checkEntry(entry.size, found.length, total, limits);
  }
  return new Map(found.sort((a, b) => a.offset - b.offset).map((e) => [e.name, e]));
}
