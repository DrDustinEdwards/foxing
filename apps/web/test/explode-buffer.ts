import { explodeEpub } from "../../../packages/core/src/domain/epub-explode";
import { openZip } from "../../../packages/core/src/domain/zip";

/** Unpacks an EPUB held in memory, keeping each file as it would be stored. */
export async function explodeBuffer(book: ArrayBuffer | Uint8Array) {
  const bytes = Buffer.from(book as ArrayBuffer);
  const zip = await openZip({
    size: bytes.length,
    read: async (offset, length) => bytes.subarray(offset, offset + length),
  });
  const files = new Map<string, Buffer>();
  const result = await explodeEpub(zip, async (path, _size, chunks) => {
    const held: Uint8Array[] = [];
    for await (const chunk of chunks) held.push(chunk);
    files.set(path, Buffer.concat(held));
  });
  return { ...result, files };
}
