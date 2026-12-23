// One EPUB for the phone, packed from the very files the website reads (R2 reader/<slug>/, already cleaned), so a position or a note
// saved on one lands in the same place on the other. Packed as it streams: no file is ever held whole, whatever the book's size.
// The archive is a plain ZIP: `mimetype` first and stored, as EPUB requires; every other entry deflated, its size and checksum
// written after its data (a data descriptor) and again in the directory at the end, which is where readers look.
import { logEvent } from "@dustinedwards/site-runtime/log";

/** The reader's own files beside the book's: left out of the EPUB. */
const NOT_IN_EPUB = new Set(["manifest.json", "position-list.json"]);
const MIMETYPE = "application/epub+zip";

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array, seed = 0): number {
  let c = ~seed >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

interface Entry {
  name: Uint8Array;
  crc: number;
  packed: number;
  size: number;
  offset: number;
  stored: boolean;
}

function header(signature: number, length: number, fill: (view: DataView) => void): Uint8Array {
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, signature, true);
  fill(view);
  return bytes;
}

// Flag 0x0800: names are UTF-8. Flag 0x0008: sizes follow the data. Method 8 is deflate, 0 is stored.
const localHeader = (e: Entry) =>
  header(0x04034b50, 30, (v) => {
    v.setUint16(4, 20, true);
    v.setUint16(6, e.stored ? 0x0800 : 0x0808, true);
    v.setUint16(8, e.stored ? 0 : 8, true);
    v.setUint32(10, 0x00210000, true); // 1980-01-01: the same bytes every time
    if (e.stored) {
      v.setUint32(14, e.crc, true);
      v.setUint32(18, e.packed, true);
      v.setUint32(22, e.size, true);
    }
    v.setUint16(26, e.name.length, true);
  });

const descriptor = (e: Entry) =>
  header(0x08074b50, 16, (v) => {
    v.setUint32(4, e.crc, true);
    v.setUint32(8, e.packed, true);
    v.setUint32(12, e.size, true);
  });

const directoryHeader = (e: Entry) =>
  header(0x02014b50, 46, (v) => {
    v.setUint16(4, 20, true);
    v.setUint16(6, 20, true);
    v.setUint16(8, e.stored ? 0x0800 : 0x0808, true);
    v.setUint16(10, e.stored ? 0 : 8, true);
    v.setUint32(12, 0x00210000, true);
    v.setUint32(16, e.crc, true);
    v.setUint32(20, e.packed, true);
    v.setUint32(24, e.size, true);
    v.setUint16(28, e.name.length, true);
    v.setUint32(42, e.offset, true);
  });

/** A ZIP of `files`, in order after `mimetype`, written as each file's bytes arrive. */
export function epubStream(
  files: AsyncIterable<{ path: string; body: ReadableStream<Uint8Array> }>,
): ReadableStream<Uint8Array> {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const entries: Entry[] = [];
  let offset = 0;
  const write = async (bytes: Uint8Array) => {
    offset += bytes.length;
    await writer.write(bytes);
  };

  void (async () => {
    const mimetype = encoder.encode(MIMETYPE);
    const first: Entry = {
      name: encoder.encode("mimetype"),
      crc: crc32(mimetype),
      packed: mimetype.length,
      size: mimetype.length,
      offset: 0,
      stored: true,
    };
    entries.push(first);
    await write(localHeader(first));
    await write(first.name);
    await write(mimetype);

    for await (const file of files) {
      const entry: Entry = {
        name: encoder.encode(file.path),
        crc: 0,
        packed: 0,
        size: 0,
        offset,
        stored: false,
      };
      await write(localHeader(entry));
      await write(entry.name);
      const measured = file.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            entry.crc = crc32(chunk, entry.crc);
            entry.size += chunk.length;
            controller.enqueue(chunk);
          },
        }),
      );
      const packed = measured.pipeThrough(
        new CompressionStream("deflate-raw") as unknown as TransformStream<Uint8Array, Uint8Array>,
      );
      for await (const chunk of packed as unknown as AsyncIterable<Uint8Array>) {
        entry.packed += chunk.length;
        await write(chunk);
      }
      await write(descriptor(entry));
      entries.push(entry);
    }

    const directoryAt = offset;
    for (const entry of entries) {
      await write(directoryHeader(entry));
      await write(entry.name);
    }
    const end = header(0x06054b50, 22, (v) => {
      v.setUint16(8, entries.length, true);
      v.setUint16(10, entries.length, true);
      v.setUint32(12, offset - directoryAt, true);
      v.setUint32(16, directoryAt, true);
    });
    await writer.write(end);
    await writer.close();
  })().catch((error) => {
    logEvent("book_file_failed", { error }, { level: "error" });
    return writer.abort(error);
  });

  return readable;
}

/**
 * A stored book as one EPUB. `version` changes when the stored book does (it is the stored manifest's own version), so it serves as the
 * ETag; null when the book has no stored files.
 */
export async function bookFile(
  bucket: R2Bucket,
  slug: string,
): Promise<{ version: string; body: () => ReadableStream<Uint8Array> } | null> {
  const prefix = `reader/${slug}/`;
  const manifest = await bucket.head(`${prefix}manifest.json`);
  if (!manifest) return null;
  async function* files() {
    let cursor: string | undefined;
    do {
      const page = await bucket.list({ prefix, cursor });
      for (const listed of page.objects) {
        const path = listed.key.slice(prefix.length);
        if (NOT_IN_EPUB.has(path) || path === "mimetype") continue;
        const object = await bucket.get(listed.key);
        if (object) yield { path, body: object.body as ReadableStream<Uint8Array> };
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  return { version: manifest.etag, body: () => epubStream(files()) };
}
